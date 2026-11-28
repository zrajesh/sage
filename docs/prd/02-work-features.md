# PRD 02: Work features

## PRJ: Projects (P1)

| ID    | Requirement                                                                                     |
| ----- | ----------------------------------------------------------------------------------------------- |
| PRJ-1 | Project with name, description, objective, status, priority, start and target dates             |
| PRJ-2 | Milestones, tasks, documents, decisions, risks, related memories                                |
| PRJ-3 | Activity history written from real events                                                       |
| PRJ-4 | Summarize progress, compare with milestones, recommend the next action, produce a status report |
| PRJ-5 | Detect stale projects, blocked tasks and conflicting priorities                                 |

**Acceptance:** every statement in a status report maps to a stored record; with no activity, the
report says there was none.

## TSK: Tasks (P1)

| ID    | Requirement                                                                  |
| ----- | ---------------------------------------------------------------------------- |
| TSK-1 | Create, edit, prioritize, schedule and link tasks to projects                |
| TSK-2 | States: inbox, planned, in progress, blocked, completed, cancelled, archived |
| TSK-3 | Subtasks and dependencies; cycles are rejected                               |
| TSK-4 | Comments and an event history                                                |
| TSK-5 | Views: inbox, today, upcoming, in progress, completed                        |
| TSK-6 | Create from conversation, extracting title, project and timeframe            |
| TSK-7 | Ask when a precise deadline is needed; never invent one                      |
| TSK-8 | Overdue detection and next-action suggestions                                |

**Acceptance**

- "Review the onboarding flow this weekend" creates one task, linked to the right project, with the weekend timeframe, and confirms it.
- Repeating a retried request creates no second task.
- Producing a plan never marks a task complete.

## WF: Background work (P1)

| ID   | Requirement                                                                          |
| ---- | ------------------------------------------------------------------------------------ |
| WF-1 | Long work continues after the browser closes                                         |
| WF-2 | Progress by step, with current status and elapsed time                               |
| WF-3 | Cancel; retry a failed run                                                           |
| WF-4 | Pause for approval or quota and resume afterwards                                    |
| WF-5 | Recover from crashes and redeploys without repeating completed external actions      |
| WF-6 | History and failure details remain visible after the platform's own run data expires |

**Acceptance:** interrupt a running research task (restart the server); it finishes with each
completed step executed once.

## AUT: Automations (P1)

| ID    | Requirement                                                                                                                                  |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| AUT-1 | Triggers: time, event (GitHub, new important mail, upcoming meeting, deadline), condition (inactive project, overdue task, repeated failure) |
| AUT-2 | Define trigger, conditions, action and required permissions; activate, pause, delete                                                         |
| AUT-3 | Test run before activation                                                                                                                   |
| AUT-4 | Execution and failure history                                                                                                                |
| AUT-5 | Pause automatically after repeated failures and notify                                                                                       |
| AUT-6 | Show expected quota use before activation                                                                                                    |

**Timing on the free plan:** scheduled items run close to their time; polled sources (mail,
calendar) are checked about every 30 minutes during waking hours. Sage displays "last checked".

**Acceptance:** a daily automation runs once per day in the owner's time zone, including across a
daylight-saving change; duplicate events run it once.

## NTF: Notifications (P1)

| ID    | Requirement                                                                                    |
| ----- | ---------------------------------------------------------------------------------------------- |
| NTF-1 | In-app inbox, browser push and email                                                           |
| NTF-2 | Priorities, deduplication, cooldowns, daily limit, quiet hours                                 |
| NTF-3 | User rules per type and channel                                                                |
| NTF-4 | Each notification explains why it was sent and links to the item; it can be dismissed or muted |
| NTF-5 | Push and email contain a short title only, not private content                                 |

**Acceptance:** during quiet hours only urgent items are delivered; the same condition does not
notify twice within its cooldown.

## BRF: Briefings and reviews (P1)

| ID    | Requirement                                                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------------------------- |
| BRF-1 | Daily briefing: today's events, due and overdue tasks, important mail, repository activity, running work, suggested focus |
| BRF-2 | Weekly review: completed work, slipped work, project movement, priorities for next week                                   |
| BRF-3 | Every item links to its source record                                                                                     |
| BRF-4 | If a source is unavailable, the briefing says which                                                                       |

**Acceptance:** a week of seeded activity yields a review containing only that activity.

## PRO: Proactive intelligence (P2)

| ID    | Requirement                                                                                         |
| ----- | --------------------------------------------------------------------------------------------------- |
| PRO-1 | Detect deadlines at risk, inactive projects, unanswered mail and monitored topic changes            |
| PRO-2 | Rank suggestions; explain each with evidence                                                        |
| PRO-3 | Accept (creates the task or action), dismiss, or mute                                               |
| PRO-4 | Autonomy levels: suggest only; act on low-risk internal items; never auto-approve sensitive actions |
| PRO-5 | Dismissed suggestions do not return unless the facts change                                         |

**Acceptance:** an inactive seeded project produces one grounded suggestion without a prompt.

## HOME: Dashboard and activity (P1)

| ID     | Requirement                                                                                          |
| ------ | ---------------------------------------------------------------------------------------------------- |
| HOME-1 | Briefing, pending approvals, tasks, running work, notifications, project health, recommended actions |
| HOME-2 | Activity: agent runs, tool executions, workflows, approvals, errors, with filters                    |
| HOME-3 | Agent monitoring: quality, failures, latency and quota use by provider                               |

**Acceptance:** each section has loading, empty, error and refresh states.
