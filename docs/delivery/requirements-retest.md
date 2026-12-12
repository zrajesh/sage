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
| CHAT-8  | failed | The prompt keeps only the last 30 messages; older messages are dropped, not summarized                                                                                                                        |
| CHAT-9  | live   | `capture.spec.ts` and `shell.spec.ts`: quick capture from the top bar, the phone bottom bar and the share target saves a note or task                                                                         |
| CHAT-10 | failed | Usage records hold the route and tokens per reply (Activity run detail), but the conversation does not show which model answered or the quota used                                                            |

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

## Not yet retested

MEM, KB, PRJ, TSK, WF, AUT, NTF, BRF, PRO, HOME, TOOL, ACT, INT, GH, GML, CAL, MCP, RSH, SHOP, MSG, ENG
and ADV: **pending** (next passes). The end-to-end specs for these areas passed in pass 1, which is
recorded with the pass that checks each row against its requirement.
