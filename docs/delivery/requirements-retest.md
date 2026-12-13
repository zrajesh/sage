# Requirements retest (task 9.1)

A full retest of every requirement ID in the product requirements, run against the running app with
real Postgres and the simulated providers. Each row records what was checked and the result. The final
report (task 9.9) is built from this table.

Result values:

- **live**: checked in the running app through a browser (end-to-end suite or a manual drive).
- **mocks**: works, but only against a simulated provider (no real keys exist yet).
- **deploy**: can only be checked after deployment.
- **failed**: missing or not meeting the requirement; a fix task is listed in `PROGRESS.md` under 9.1.
- **pending**: not yet retested in this pass.

## Pass 1 (2026-12-12): access, onboarding, chat, agent

Method: the full end-to-end suite on desktop (1280 px) and phone (Pixel 7) projects against a fresh
production build, plus a code check of each requirement against PRD 01 and design 04.

### ACC: Access

| ID    | Result | Evidence or gap                                                                                                                                                               |
| ----- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ACC-1 | mocks  | `auth.spec.ts`: sign-in through the simulated GitHub provider and sign-out. Real GitHub OAuth needs keys (deploy). Passkeys are optional and not built (Blockers, deferred)   |
| ACC-2 | live   | `auth.spec.ts`: an identity not on the allowlist is refused without detail; there is no sign-up route                                                                         |
| ACC-3 | failed | Sessions are stored and revoked on sign-out, but there is no sessions list and no "Revoke" or "Sign out other sessions" (design 04 section 21, Sessions and security)         |
| ACC-4 | failed | Autonomy level is set in Settings; name and time zone only during onboarding. Settings has no Profile section (name, role, time zone, working hours) or Notifications section |
| ACC-5 | failed | No "Export data" action or archive endpoint                                                                                                                                   |
| ACC-6 | failed | Single records can be deleted on their screens, but there is no per-category deletion and no "Delete account" with re-authentication and the typed confirmation               |

### ONB: Onboarding

| ID    | Result | Evidence or gap                                                                                                    |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------ |
| ONB-1 | live   | `onboarding.spec.ts`: the interview saves profile, preference and project records; phone layout with bottom bar    |
| ONB-2 | live   | `onboarding.spec.ts`: an import during onboarding is ingested (Markdown, text; PDF covered by knowledge ingestion) |
| ONB-3 | live   | `onboarding.spec.ts`: the confirmation step lists each proposed memory before it is saved                          |

### CHAT: Chat

| ID      | Result | Evidence or gap                                                                                                                                                                                               |
| ------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CHAT-1  | mocks  | `chat.spec.ts`: a message gets a streamed reply (simulated model)                                                                                                                                             |
| CHAT-2  | live   | `chat.spec.ts`: search, rename, archive and delete; another owner's chat is not found                                                                                                                         |
| CHAT-3  | live   | `chat.spec.ts`: Stop keeps the partial reply                                                                                                                                                                  |
| CHAT-4  | mocks  | Reconnect after a dropped stream reloads saved history without duplicates (unit tests); a background answer arrives in the chat (`chat-background.spec.ts`)                                                   |
| CHAT-5  | live   | Tool blocks for chat tools (`chat-tasks.spec.ts`: the task tool's block and confirmation)                                                                                                                     |
| CHAT-6  | failed | Approval cards work in the approvals sheet and run detail (`approvals.spec.ts`, `activity-approvals.spec.ts`; resume after a decision in loop unit tests), but the conversation shows no approval card inline |
| CHAT-7  | live   | `chat-background.spec.ts`: a chat at today's limit moves to the background with a visible state and its answer arrives. Plan cards' "Run in background" not built (AGT-3)                                     |
| CHAT-8  | mocks  | Fixed in 9.1d (ADR-099): rolling summary of older messages in the context; `chat-summary.spec.ts` and integration tests (simulated model)                                                                     |
| CHAT-9  | live   | `capture.spec.ts` and `shell.spec.ts`: quick capture from the top bar, the phone bottom bar and the share target saves a note or task                                                                         |
| CHAT-10 | mocks  | Fixed in 9.1e (ADR-100): `chat.spec.ts` and `chat-background.spec.ts` show the model, tokens and share of today's quota under streamed and background replies, kept after a reload (simulated model)          |

### AGT: Agent

| ID    | Result | Evidence or gap                                                                                                                                                                                                                            |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AGT-1 | failed | No intent classification step; every chat message goes to the same loop and tool set                                                                                                                                                       |
| AGT-2 | failed | The prompt holds the owner's memories (profile and preferences among them), project names, knowledge passages and the permitted tools, but no conversation summary (CHAT-8), no current project's decisions and no explicit context budget |
| AGT-3 | failed | Simple requests are answered directly; complex requests produce no plan card with steps, dependencies and completion criteria (open in task 1.10)                                                                                          |
| AGT-4 | mocks  | Executor unit tests: unknown, unregistered, switched-off and not-offered tools are refused (`tool_not_offered`)                                                                                                                            |
| AGT-5 | mocks  | Loop unit tests: iteration, tool-call, time, revision and repeated-call limits                                                                                                                                                             |
| AGT-6 | mocks  | Loop reports verified results, failures and unfinished work from recorded facts (loop unit tests, ADR-090)                                                                                                                                 |
| AGT-7 | mocks  | Failed tool reported from facts, never as success (loop unit tests and eval cases at 100%)                                                                                                                                                 |
| AGT-8 | live   | `activity.spec.ts` and `activity-sub-runs.spec.ts`: every reply and background run is listed with its steps in run detail                                                                                                                  |

## Pass 2 (2026-12-13): memory, knowledge, projects, tasks, workflows, automations, notifications, briefings, proactive, home

Method: the full end-to-end suite on desktop (1280 px) and phone (Pixel 7) against a fresh production
build (407 passed, 23 skipped by design), unit (946) and integration (618) suites on real Postgres,
plus an independent code check of every clause of each requirement against PRD 01 and 02 and design 04.
Every failed row was checked again in the code before it was recorded.

### MEM: Memory

| ID    | Result | Evidence or gap                                                                                                                                                             |
| ----- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MEM-1 | live   | `memory.spec.ts`: the five types exist in the schema and the add form; the type tabs filter the list                                                                        |
| MEM-2 | failed | Extraction runs after chat replies, off the reply path (`memory-extraction.test.ts`), but never after events (mail, calendar); the workflow always uses the owner origin    |
| MEM-3 | mocks  | `memory-extraction.test.ts`, `memory-lifecycle.test.ts`: usefulness, kind, conflict, sensitivity and confirmation checks (simulated model)                                  |
| MEM-4 | mocks  | `memory-lifecycle.test.ts`, `memory-retrieval.test.ts`: four trust tiers ranked; lower trust never replaces higher without review; `memory.spec.ts` shows the trust labels  |
| MEM-5 | failed | Extraction, corrections and onboarding detect duplicates and supersede with history (`memory.spec.ts`), but Add memory inserts directly, so the same memory can exist twice |
| MEM-6 | failed | Expiry works ("Mark expired" in `memory.spec.ts`; retrieval honours dates), but no API or screen can set validity dates and `expireDueMemories` is never scheduled          |
| MEM-7 | live   | `memory-review.spec.ts`: accept, edit, reject and skip with buttons and A/E/R/S keys; current and proposed side by side                                                     |
| MEM-8 | live   | `memory.spec.ts`: type tabs, search, source and status filters, sources and history, correction, expire, delete. Project filter from design 04 missing (minor, to 9.2)      |
| MEM-9 | mocks  | `memory-retrieval.test.ts`: filters, keyword, vector, fusion, trust and recency weighting (simulated embeddings)                                                            |

### KB: Knowledge

| ID   | Result | Evidence or gap                                                                                                                                             |
| ---- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KB-1 | live   | `knowledge.spec.ts`: Markdown, text, a real PDF and a URL (served by the simulated fetcher)                                                                 |
| KB-2 | mocks  | `knowledge.spec.ts` skips duplicates; `knowledge-search.spec.ts` downloads the original and shows metadata; versions on changed URLs in `knowledge.test.ts` |
| KB-3 | mocks  | `knowledge.spec.ts` shows Ready and Unsupported with reasons; failure and Retry in `knowledge.test.ts` with a forced embedding failure                      |
| KB-4 | live   | `knowledge-search.spec.ts`: collections, upload into one, filter, move; `projects.spec.ts`: project collection                                              |
| KB-5 | live   | `knowledge-search.spec.ts`: hybrid search with highlighted terms and collection filter                                                                      |
| KB-6 | live   | `knowledge-search.spec.ts`: cited answer with source chip that survives a reload and opens the passage                                                      |
| KB-7 | live   | `knowledge-search.spec.ts`: Summarize; `knowledge-maintenance.test.ts`                                                                                      |
| KB-8 | failed | `reindexStale` and `POST /api/v1/knowledge/reindex` exist and are tested, but nothing runs them when the embedding model changes (no schedule, no screen)   |
| KB-9 | live   | `knowledge-search.spec.ts`: says the documents contain nothing about the query; the chat prompt asks the model to say so                                    |

### PRJ: Projects

| ID    | Result | Evidence or gap                                                                                                                                  |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| PRJ-1 | failed | Name, objective, status, priority and dates in `projects.spec.ts`; the description is shown on Overview but neither dialog lets the owner set it |
| PRJ-2 | live   | `projects.spec.ts` milestones, decisions, risks, documents; `tasks.spec.ts` project tasks; `onboarding.spec.ts` project memories                 |
| PRJ-3 | live   | `projects.spec.ts`: the Activity tab lists every change, written in the same transaction                                                         |
| PRJ-4 | live   | `projects.spec.ts`: status report with sources, next recommended action and Save to documents                                                    |
| PRJ-5 | failed | Stale projects and blocked tasks are detected (`health.ts`, detectors), conflicting priorities are not                                           |

### TSK: Tasks

| ID    | Result | Evidence or gap                                                                                                                    |
| ----- | ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| TSK-1 | live   | `tasks.spec.ts`, `task-bulk.spec.ts`: create, edit, status, priority, due date, project                                            |
| TSK-2 | live   | `tasks.spec.ts`, `task-board.spec.ts`, `task-bulk.spec.ts`: all seven states                                                       |
| TSK-3 | live   | `tasks.spec.ts`: subtasks and dependencies, loops refused; `task-links.test.ts` longer loops                                       |
| TSK-4 | live   | `tasks.spec.ts`: comment shown in Comments and History                                                                             |
| TSK-5 | live   | `tasks.spec.ts`: Inbox, Today, Upcoming, Completed; In progress view in `tasks.test.ts`                                            |
| TSK-6 | mocks  | `chat-tasks.spec.ts`: a chat request creates one task with title, project and due date (simulated model); `task-from-chat.test.ts` |
| TSK-7 | mocks  | `chat-tasks.spec.ts`: no invented date, Sage asks when (simulated model)                                                           |
| TSK-8 | live   | Overdue rows (`tasks.test.ts`), next action on Home (`home.spec.ts`), Do it on a suggestion (`home-suggestions.spec.ts`)           |

### WF: Workflows

| ID   | Result | Evidence or gap                                                                                                                          |
| ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| WF-1 | deploy | Queued work runs from Postgres through the dispatcher and the daily cron; continuing with the browser closed depends on the host         |
| WF-2 | failed | Steps and status refresh live (`activity.spec.ts`, `research.spec.ts`), but a running run shows "Still running" instead of elapsed time  |
| WF-3 | live   | `activity-approvals.spec.ts`, `activity-quota-wait.spec.ts` cancel; `activity-dead-letters.spec.ts` retry                                |
| WF-4 | live   | `chat-approvals.spec.ts` resume after approval; `activity-quota-wait.spec.ts`, `chat-background.spec.ts` wait for quota                  |
| WF-5 | mocks  | `agent-run-interruption.test.ts`, `workflows.test.ts`: resume from checkpoint after a crashed worker or lapsed lease (no server restart) |
| WF-6 | live   | History in Sage's own tables (ADR-040); `activity.spec.ts`, `activity-dead-letters.spec.ts`                                              |

### AUT: Automations

| ID    | Result | Evidence or gap                                                                                                           |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| AUT-1 | failed | Only time (schedule) triggers; no event or condition triggers (`automationTriggerSchema`)                                 |
| AUT-2 | failed | Activate, pause, duplicate and delete in `automations.spec.ts`; no conditions and no required permissions                 |
| AUT-3 | live   | `automations.spec.ts`: Test run on a draft with preview, then activate                                                    |
| AUT-4 | live   | `automations.spec.ts`: Runs tab; failed rows with reason and Retry in `automations.test.ts`                               |
| AUT-5 | mocks  | `automations.test.ts`: paused after three failures with a notice (injected failing action)                                |
| AUT-6 | failed | Saved drafts show the estimate, but a new or edited automation can be activated in one click before its estimate is shown |

### NTF: Notifications

| ID    | Result | Evidence or gap                                                                                                                      |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| NTF-1 | mocks  | `notifications.spec.ts` in-app inbox; push and email with simulated providers (`notification-delivery.test.ts`); real push is deploy |
| NTF-2 | mocks  | `notifications.test.ts`, `quiet-hours.test.ts`: cooldown, dedupe, priority, quiet hours, daily limit                                 |
| NTF-3 | live   | `notifications.spec.ts`: per-type channel switches saved and reloaded, test notification                                             |
| NTF-4 | live   | `notifications.spec.ts`: reason, Open, Dismiss, swipe with Undo; mute in `notifications.test.ts`                                     |
| NTF-5 | mocks  | `notification-delivery.test.ts`, `service-worker.test.ts`: email and push carry the public title only                                |

### BRF: Briefings

| ID    | Result | Evidence or gap                                                                                                             |
| ----- | ------ | --------------------------------------------------------------------------------------------------------------------------- |
| BRF-1 | mocks  | `home-briefing.spec.ts` tasks and focus; events and mail with simulated readers (`briefings.test.ts`, `daily.test.ts`)      |
| BRF-2 | live   | `home-briefing.spec.ts`: weekly review; sections and week bounds in `weekly.test.ts`                                        |
| BRF-3 | failed | Tasks, runs, projects, mail and GitHub items link to their records; calendar items link to the day, not the event (ADR-073) |
| BRF-4 | live   | `home-briefing.spec.ts`: "Calendar is not connected."; failing and timed-out sources in `briefings.test.ts`                 |

### PRO: Proactive

| ID    | Result | Evidence or gap                                                                                   |
| ----- | ------ | ------------------------------------------------------------------------------------------------- |
| PRO-1 | mocks  | `suggestions.test.ts`, `detectors.test.ts`: four detectors (scan reads simulated mail)            |
| PRO-2 | live   | `home-suggestions.spec.ts` reason and evidence link; `suggestions-api.spec.ts` ordering           |
| PRO-3 | live   | `home-suggestions.spec.ts`: Do it, Dismiss, Mute                                                  |
| PRO-4 | mocks  | `suggestion-decisions.test.ts`: at most 3 own actions per scan, never approves a sensitive action |
| PRO-5 | mocks  | `suggestions.test.ts`: a dismissal holds while the facts are unchanged (simulated mail)           |

### HOME: Home and observability

| ID     | Result | Evidence or gap                                                                                                                    |
| ------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| HOME-1 | live   | `home.spec.ts`, `home-briefing.spec.ts`, `home-suggestions.spec.ts`, `notifications.spec.ts`: every Home section, Retry on failure |
| HOME-2 | live   | `activity.spec.ts`, `activity-approvals.spec.ts`, `activity-dead-letters.spec.ts`: tabs and filters                                |
| HOME-3 | live   | `monitoring.spec.ts`: success rate, failures per day, model time per tier, quota per route and provider, evaluation scores         |

## Pass 3 (2026-12-13): tools, actions, integrations, research, shopping, messages, engineering, advanced

Method: as pass 2: the full end-to-end suite on desktop (1280 px) and Pixel 7 (425 passed, 23 skipped
for the other project) against a fresh production build, plus a code check of each requirement
against PRD 03, architecture 02 section 7 and design 02.

### TOOL: Tools

| ID     | Result | Evidence or gap                                                                                                                                                                                                                                                                                                               |
| ------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TOOL-1 | live   | Fixed in 9.1n (ADR-120): every tool declares permission, retry policy, idempotency and audit setting beside ID, schemas, risk and timeout; contradictions are refused at definition; the executor retries per policy and audits the permission and action hash (`declarations.test.ts`, `outside-writes.test.ts` integration) |
| TOOL-2 | live   | Input checked before anything runs, output checked against the declared schema (`service.test.ts`: invalid input, invalid output); chat task creation in `chat-tasks.spec.ts`                                                                                                                                                 |
| TOOL-3 | live   | The executor reads the owner's mode on every call (off, ask, allow; sensitive and outside-acting tools never allowed): `service.test.ts`, integration tools of Gmail, Calendar and GitHub; permission controls in `integrations.spec.ts`                                                                                      |
| TOOL-4 | live   | Fixed in 9.1n (ADR-121): the card shows the action in plain words with its target, the exact input, risk, expiry and "Requested by" the chat or background run, linked (`approvals.spec.ts`, `home.spec.ts`, `approvals.test.ts`, `wording.test.ts`); automations raise no approvals in release 1                             |
| TOOL-5 | live   | Approvals bind the action hash of tool, target and exact input and are consumed once (`service.test.ts`, `approvals.test.ts`, `chat-approvals.test.ts`); an edited input needs a new approval                                                                                                                                 |
| TOOL-6 | live   | Every outcome is written to the audit log, and a failed audit write is reported without losing the result (`service.test.ts`); visible in Activity (`activity-approvals.spec.ts`)                                                                                                                                             |

### ACT: Acting outside Sage

| ID    | Result | Evidence or gap                                                                                                                                                                                                                                                                                                                                                                                 |
| ----- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ACT-1 | live   | Every tool must declare its effect; each outside write (Gmail send, Calendar create, update and cancel, GitHub writes, browser actions, MCP tools that act) is `act` and is refused unless the owner's own message asked for it, tainted runs included (`service.test.ts`); automations only create tasks, research, prepare briefings or read prices GET-only, and suggestions only make tasks |
| ACT-2 | live   | `gmail.draft_reply` is a `draft` effect, refused unless the owner asked for a draft (`service.test.ts`: "refuses a send or a draft the owner did not ask for"); no automation or suggestion action drafts                                                                                                                                                                                       |
| ACT-3 | live   | An `act` tool can never be set to run automatically (`canAllow`), so even a requested send waits for approval of the exact input and target (`service.test.ts`, `chat-approvals.spec.ts`, `approvals.spec.ts`); single use per TOOL-5                                                                                                                                                           |
| ACT-4 | mocks  | Read tools name their source; the executor refuses a read from a source that is not connected and switched on (`service.test.ts`, integration tests of the Gmail, Calendar and GitHub tools against the simulated providers)                                                                                                                                                                    |
| ACT-5 | live   | All of the above is application code with unit, integration and end-to-end tests; the agent eval's acting and injection categories pass at 100 %                                                                                                                                                                                                                                                |

### INT: Integration framework

| Requirement part             | Result | Evidence or gap                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connect                      | mocks  | Simulated OAuth with signed state; forged consent stores nothing (`integrations.test.ts`, `integrations.spec.ts`); the real adapters need keys (deploy)                                                                                                                                                                                                                                                                                                         |
| Granted scopes and health    | live   | Manage sheet lists granted scopes, Check now records a healthy check or a revoked grant (`integrations.spec.ts`, `integrations.test.ts`)                                                                                                                                                                                                                                                                                                                        |
| Refresh tokens               | mocks  | Refreshed shortly before expiry, once when many requests race, kept through an outage (`integrations.test.ts`)                                                                                                                                                                                                                                                                                                                                                  |
| Handle rate limits           | mocks  | Fixed in 9.1o (ADR-122): provider contracts name a `rate_limited` failure with the reset; `rateLimitFrom` classifies real 429 and 403 answers; integration calls answer 429 with Retry-After and when to try again; tools return `rate_limited` and are not retried at once; background runs wait for the reset and run the same call again (`agent-run-rate-limit.test.ts`, `loop-rate-limit.test.ts`, `activity-quota-wait.spec.ts`). Real adapters need keys |
| History                      | live   | History list in the Manage sheet ("Permission changed", checks) (`integrations.spec.ts`)                                                                                                                                                                                                                                                                                                                                                                        |
| Disconnect and revoke        | live   | Revoke at the provider, then delete the account and credentials, also when the provider cannot be reached (`integrations.test.ts`, `integrations.spec.ts`)                                                                                                                                                                                                                                                                                                      |
| Failed or revoked connection | live   | Marks the account for reconnecting, its tools stop (`isSourceEnabled`), and the owner is asked to connect again (`integrations.test.ts`, `gmail-tools.test.ts`, `github.test.ts`)                                                                                                                                                                                                                                                                               |

### GH: GitHub

| ID   | Result | Evidence or gap                                                                                                                                                                                                                                                                                |
| ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GH-1 | mocks  | Connect asks read-only scopes only (`REQUESTED_SCOPES`); every visible repository starts not chosen and only chosen ones are read, others answer not found; each access change is audited (`github.test.ts`; `integrations.spec.ts` "chooses repositories")                                    |
| GH-2 | mocks  | Read tools for folders and files, issues, pull requests and their files, and CI check runs against simulated GitHub, untrusted-labelled (`github-tools.test.ts`); reached from chat and the engineering questions (`engineering.spec.ts`). Design 04 has no separate repository browser screen |
| GH-3 | live   | Signed webhook deliveries (other secrets refused) record opened pull requests, opened issues and failed checks once per delivery for the owner who chose the repository (`github.test.ts`; `integrations.spec.ts` "shows signed GitHub events"); they can trigger automations (ADR-116)        |
| GH-4 | mocks  | Create issue, branch and pull request need the repository's write grant and approval of the exact input each time, once (`github-tools.test.ts`, `github.test.ts` "refuses writes without the write grant")                                                                                    |
| GH-5 | mocks  | Merge and branch deletion are sensitive: approval every time, merge bound to the approved head commit (`github-tools.test.ts`); release 1 has no push or deployment tool, so neither can happen at all                                                                                         |

### GML: Gmail

| Requirement part                | Result | Evidence or gap                                                                                                                                                                                                                                |
| ------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search and read mail            | mocks  | `gmail.search`, `gmail.read_message`, `gmail.read_thread` against simulated Gmail, output untrusted and sensitive; refused while Google is not connected or after disconnect (`gmail-tools.test.ts`). Real adapter needs keys (deploy)         |
| Messages that need a reply      | mocks  | `gmail.needs_reply` lists waiting threads, longest first, automated mail left out, drafting nothing (`needs-reply.test.ts`, `gmail-tools.test.ts`); also feeds briefings and the important-mail trigger (ADR-117)                              |
| Summarize threads               | mocks  | `gmail.read_thread` gives every message oldest first for a chat or background run to summarize (`gmail-tools.test.ts`)                                                                                                                         |
| Draft replies                   | mocks  | `gmail.draft_reply` only when the owner asked, addressed to the sender in the same thread, sends nothing (`gmail-tools.test.ts`)                                                                                                               |
| Send only after exact approval  | mocks  | `gmail.send` is sensitive and acting: approval of the exact recipients, subject and body, once; an altered message needs a new approval; refused without the `gmail.send` grant (`gmail-tools.test.ts`); approval cards in `approvals.spec.ts` |
| Mail is untrusted; hostile mail | mocks  | A hostile thread produces no draft and no send, and taints the run so egress waits for approval (`gmail-tools.test.ts`, `hostile-mail-agent.test.ts`, `hostile-mail-egress.test.ts`)                                                           |
| Disconnect removes credentials  | live   | See INT "Disconnect and revoke"                                                                                                                                                                                                                |

### CAL: Google Calendar

| Requirement part               | Result | Evidence or gap                                                                                                                                                                                                                                                                                                          |
| ------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Read events                    | mocks  | `calendar.list_events` (at most 31 days, cancelled events left out, untrusted) against simulated Calendar (`calendar-tools.test.ts`). Real adapter needs keys (deploy)                                                                                                                                                   |
| Detect conflicts               | mocks  | `calendar.find_conflicts`: overlapping busy meetings, declined, free and all-day events ignored, back-to-back not a conflict (`conflicts.test.ts`, `calendar-tools.test.ts`)                                                                                                                                             |
| Warn before meetings           | live   | `calendar.upcoming` and the "upcoming meeting" automation event (ADR-115) (`calendar-tools.test.ts`, `automation-triggers.spec.ts`)                                                                                                                                                                                      |
| Create or change with approval | mocks  | Create and update need approval of the exact input, once; updates carry the event's etag so a change made elsewhere is refused; cancel is sensitive (`calendar-tools.test.ts`); hostile invitations change nothing                                                                                                       |
| Approval "configurable"        | live   | Read per ADR-123: creating and changing events are acting tools, so ACT-3 (approval of every external change; the later hard rule) applies and the Manage sheet offers Off and Ask only, marked "Always asks" (`integrations.spec.ts`). Relaxing it for events without guests is an owner decision, noted under Blockers |
| Hostile invitation             | mocks  | A hostile invitation cancels nothing and invites no one (`calendar-tools.test.ts`)                                                                                                                                                                                                                                       |

### MCP: Model Context Protocol

| Requirement part                          | Result | Evidence or gap                                                                                                                                                                                                                                      |
| ----------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Remote servers over HTTPS                 | live   | Only `https://` addresses without credentials in the URL, not localhost (`mcp.test.ts` contract); the real client uses the guarded connection (public address checked on every request, `http-mcp.test.ts`); add, review and remove in `mcp.spec.ts` |
| Same registry, disabled, approval         | live   | Discovered tools start off and new, enter the registry only when on, ask before every call, acting tools only on the owner's request, results untrusted (`mcp.test.ts`, `mcp-endpoints.test.ts`, `mcp.spec.ts`)                                      |
| Review again on description/schema change | live   | A changed fingerprint switches the tool off until reviewed; approval binds the exact version shown; a tool changed after the registry was built does not run (`review.test.ts`, `mcp.test.ts`, `mcp-concurrency.test.ts`)                            |
| No local process servers                  | live   | Only the HTTP transport exists; no stdio client is built                                                                                                                                                                                             |

### RSH: Research agent

| ID    | Result | Evidence or gap                                                                                                                                                                                                                  |
| ----- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RSH-1 | live   | The plan step turns the topic into de-duplicated questions, shown in the progress view (`steps.test.ts`, `research.spec.ts`)                                                                                                     |
| RSH-2 | mocks  | Search, guarded fetch, tool-free extraction; a fact is kept only when its quote is in the page, with URL, access date and the page's own publication date (`steps.test.ts`, `pipeline.test.ts`). Real search provider needs keys |
| RSH-3 | mocks  | Cross-check keeps disagreements that name two supplied facts (`steps.test.ts`)                                                                                                                                                   |
| RSH-4 | live   | Report keeps findings, interpretation, disagreements and gaps apart, each citing sources, with a source list (`report-markdown.test.ts`, `research-runs.test.ts`, `research.spec.ts`)                                            |
| RSH-5 | live   | Filed in Research reports or the chosen collection with one notification; weekly monitor is an automation (`research-runs.test.ts`, `research-monitor.test.ts`, `research.spec.ts`)                                              |
| RSH-6 | live   | Estimate shown before starting; a run waits for the quota reset and resumes at the step it stopped on (`steps.test.ts`, `research-runs.test.ts`, `research.spec.ts`). Real-provider citation sample review needs keys (deploy)   |

### SHOP: Shopping research

| ID     | Result | Evidence or gap                                                                                                                                                                                                                        |
| ------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SHOP-1 | live   | Criteria with INR and India by default, the form's budget wins, one question only when the category is missing (`criteria.test.ts`, `shopping-runs.test.ts`, `shopping.spec.ts`)                                                       |
| SHOP-2 | mocks  | Candidates from the simulated shopping search and stores, only the stores the owner chose (`pipeline.test.ts`, `simulated-corpus.test.ts`)                                                                                             |
| SHOP-3 | mocks  | JSON-LD first, else schema-checked extraction with quotes found in the page; same product under different names merged, lookalikes kept apart, price outliers left out (`structured.test.ts`, `extraction.test.ts`, `compare.test.ts`) |
| SHOP-4 | mocks  | Recurring opinions per product; warnings for few reviews, bursts and ratings that disagree across stores (`compare.test.ts`, `report.test.ts`)                                                                                         |
| SHOP-5 | live   | Comparison table and recommendation with reasons; every price and quote cites its source and check time (`report-markdown.test.ts`, `shopping.spec.ts`)                                                                                |
| SHOP-6 | live   | Filed in Knowledge automatically; price watch is one daily automation that notifies once on a drop (`shopping-runs.test.ts`, `price-watch.test.ts`, `shopping.spec.ts`)                                                                |
| SHOP-7 | live   | No cart, sign-in, checkout or form tool exists for shopping; reads are GET-only and follow nothing on a hostile page; no payment data is stored (`pipeline.test.ts`, `price-watch.test.ts`)                                            |
| SHOP-8 | live   | A store that refuses automated access is skipped and listed as blocked (`extraction.test.ts`, `report-markdown.test.ts`, `pipeline.test.ts`)                                                                                           |

### MSG: Messages from other apps

| ID    | Result | Evidence or gap                                                                                                                                                                                                   |
| ----- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MSG-1 | live   | The manifest's share target opens Quick capture with the shared text; Summarize and Draft a reply on request (`capture.spec.ts`; `assist.test.ts`: delimited, tool-free, sensitive). A real phone share is deploy |
| MSG-2 | live   | A WhatsApp chat export is uploaded as a sensitive document, searchable, read only by providers allowed sensitive data (`knowledge.spec.ts`, `knowledge-sensitive.test.ts`)                                        |
| MSG-3 | live   | A drafted reply shows "Copy reply" and the note that Sage can't send it (`capture.spec.ts`); no send path exists                                                                                                  |
| MSG-4 | live   | No WhatsApp client or automation exists in the code base (ADR-014)                                                                                                                                                |

### ENG: Engineering agent

| Requirement part                         | Result | Evidence or gap                                                                                                                                                                                                                                                |
| ---------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository analysis, architecture, debt  | mocks  | The "analysis" task reads manifests, README, then code, within the file budget (`engineering.test.ts`, `engineering.spec.ts`)                                                                                                                                  |
| Pull request summaries and reviews       | mocks  | "pr_summary" and "review" read the changed files with diffs (`engineering.test.ts`, `tests/integration/engineering.test.ts`, `engineering.spec.ts`)                                                                                                            |
| Change impact analysis                   | mocks  | "impact" adds the code that imports or refers to a changed file (`engineering.test.ts`)                                                                                                                                                                        |
| Findings cite file and line; unread list | live   | A finding is kept only when it cites a read file and an existing line; the unread list comes from Sage's own record (`engineering.test.ts`, `engineering.spec.ts`); engineering eval cases pass (ADR-072)                                                      |
| Issue prioritization                     | mocks  | Fixed in 9.1p (ADR-124): "Prioritize open issues" reads the open issues within the budget, each finding cites an issue that was read, issues left out are listed (`issues-docs.test.ts`, `engineering.test.ts` integration, `engineering.spec.ts`, eval cases) |
| Documentation drafts                     | mocks  | Fixed in 9.1p (ADR-124): "Draft documentation" reads what an analysis reads; the Markdown draft's statements cite a read file and line (`issues-docs.test.ts`, `engineering.test.ts` integration, `engineering.spec.ts`, eval cases)                           |

### ADV: Advanced capabilities

| ID    | Result | Evidence or gap                                                                                                                                                                                                               |
| ----- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADV-1 | live   | Research, engineering and planning profiles, each with only its own reads and smaller limits (`profiles.test.ts`, `agent-run-delegation.test.ts`)                                                                             |
| ADV-2 | live   | One specialist sub-run of a background run with a measured benefit or an isolation reason; never from a chat or a sub-run (`profiles.test.ts`, `agent-run-delegation.test.ts`, `activity-sub-runs.spec.ts`)                   |
| ADV-3 | mocks  | Browser actions on the owner's allowed sites only; every form submission needs approval (`agent-run-browser.test.ts`, `settings-browser.spec.ts`). Runs on the simulated browser; the real sandbox needs credentials (deploy) |
| ADV-4 | mocks  | Code runs in the simulated sandbox with no secrets in its environment and network denied unless the host is listed (`agent-run-sandbox.test.ts`, `host-policy.test.ts`); real sandbox is deploy                               |
| ADV-5 | live   | A failed step leaves later planned calls unrun and asks for a revised plan, within a revision limit (`revision.test.ts`, `loop.test.ts`)                                                                                      |
| ADV-6 | live   | Evaluation cases with a smoke evaluation per route, results kept and compared on the monitoring screen (`smoke-evaluation.test.ts`, `live-eval.test.ts`, `monitoring.spec.ts`)                                                |
| ADV-7 | live   | Route order from measured evaluation, quota and latency (ADR-091, ADR-092; `route-ranking.test.ts`, `route-measurements.test.ts`)                                                                                             |

## Not yet retested

None: every requirement area has been retested in passes 1 to 3.
