# Design 04: Screens

For each screen: purpose, layout, regions, every action with its button variant, and the states
that differ from the [standard data states](05-patterns.md#1-data-states). Button notation:
`primary`, `secondary`, `ghost`, `destructive`, `destructive-ghost`, `link`; size `md` unless stated.

---

## 1. Sign in (`/sign-in`)

**Purpose:** let the owner in; refuse everyone else.
**Layout:** centred column 400 px on `--bg`; small Sage mark, `text-3xl` "Welcome back", one line
"Sign in to continue."

| Action               | Variant                               | Result                                 |
| -------------------- | ------------------------------------- | -------------------------------------- |
| Continue with GitHub | `primary lg`, GitHub icon, full width | OAuth sign-in                          |
| Use a passkey        | `secondary lg`, full width            | Passkey prompt (shown when one exists) |

**States:** signing in (button loading); refused: danger banner "This account cannot sign in to
this Sage." with no further detail; provider error: "GitHub sign-in failed. Try again."

---

## 2. Onboarding (`/onboarding`)

**Purpose:** create the first profile, preferences and projects.
**Layout:** centred 560 px, step indicator (4 dots) at top, one question per step, `text-3xl`
question title.

| Step                   | Content                                                            | Actions                                                  |
| ---------------------- | ------------------------------------------------------------------ | -------------------------------------------------------- |
| 1 About you            | Name, role, time zone (detected), working hours                    | `primary` "Continue"                                     |
| 2 How you like answers | Segmented: Short / Balanced / Detailed; tone chips                 | `secondary` "Back", `primary` "Continue"                 |
| 3 Your projects        | Repeating rows: name, one-line goal, status; "Add project" `ghost` | `secondary` "Back", `ghost` "Skip", `primary` "Continue" |
| 4 Bring your notes     | File drop zone (Markdown, text, PDF)                               | `secondary` "Back", `ghost` "Skip", `primary` "Continue" |
| 5 Review               | List of proposed memories with checkboxes, each editable inline    | `secondary` "Back", `primary` "Finish setup"             |

**States:** import progress per file; finishing shows "Setting up your workspace" for at most 3 s
then Home.

---

## 3. Home (`/`)

**Purpose:** what matters today, at a glance.
**Layout:** page title "Good morning, {name}" (`text-2xl`) with date in muted mono; grid of cards
(2 columns xl, 1 column below lg). Order:

| Card                        | Content                                                                                                                                                       | Actions                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Daily briefing (full width) | Summary paragraph, then sections: Today's schedule, Due and overdue, Needs a reply, Repository activity, Running work, Suggested focus; source chips per item | `ghost sm` "Regenerate", `link` "Open briefing"                                              |
| Needs your approval         | Up to 3 approval cards (compact)                                                                                                                              | `link` "View all"                                                                            |
| Today's tasks               | Task rows (max 7)                                                                                                                                             | `ghost sm` "Add task", `link` "Open tasks"                                                   |
| Running work                | Run rows with progress                                                                                                                                        | `link` "Open activity"                                                                       |
| Suggestions                 | Up to 3 suggestion items with evidence chips                                                                                                                  | Per item: `secondary sm` "Do it", `ghost sm` "Dismiss", overflow menu "Mute this suggestion" |
| Project health              | Project rows with health pill and next action                                                                                                                 | `link` "All projects"                                                                        |
| Notifications               | Latest 5                                                                                                                                                      | `link` "Open inbox"                                                                          |

**Empty (first day):** briefing card shows "Your first briefing arrives tomorrow at {time}" with
`secondary` "Generate now".

---

## 4. Chat list (`/chat`)

**Layout:** desktop two panes: conversation list 300 px + empty conversation pane. Mobile: list
only.
**List header:** `text-lg` "Chats", `primary sm` "New chat", search field, filter menu
(Active, Archived, by project).
**Rows:** title, last message preview (1 line), project chip, relative time; row menu: Rename,
Pin, Move to project, Archive, `destructive-ghost` Delete.
**Empty:** "No conversations yet" + `primary` "Start a chat".

---

## 5. Conversation (`/chat/[id]`)

**Layout:** reading column 720 px centred; header 48 px: title (editable inline), project chip,
menu (Rename, Pin, Export as Markdown, Archive, Delete). Composer pinned at bottom. Right panel
(xl) shows Sources and Run details for the selected message.

**Message stream:** owner messages, Sage replies, tool call blocks, plan cards, approval cards,
citations, background-task links ("Moved to background — View progress").

| Action                  | Variant                                  | Where                             |
| ----------------------- | ---------------------------------------- | --------------------------------- |
| Send                    | `primary icon`                           | Composer                          |
| Stop                    | `secondary` with square icon             | Composer while streaming          |
| Attach file             | `ghost icon`                             | Composer                          |
| Context: project        | Combobox chip                            | Composer                          |
| Copy, Retry             | `ghost icon sm`                          | Reply footer on hover             |
| Edit and resend         | `ghost icon sm`                          | Owner message on hover            |
| Approve / Reject / Edit | Approval card                            | Inline                            |
| Run in background       | `secondary sm`                           | Plan card                         |
| Open source             | Source chip                              | Inline                            |
| Scroll to latest        | `secondary icon` floating, bottom centre | When scrolled up during streaming |

**Special states:**

- Streaming: activity line, working indicator text, partial Markdown rendered safely.
- Stopped: "Stopped" muted label under the partial reply; `ghost sm` "Continue".
- Quota waiting: info banner "All models for this task are at today's limit. Resumes at 05:45." with
  `secondary sm` "Run in background when available".
- Failed reply: danger inline block with the error and `secondary sm` "Retry"; the owner's message
  is kept.
- Reconnecting: muted "Reconnecting…" under the last message; no duplicated text.
- Empty conversation: centred Sage mark, "What can I help with?", 4 suggestion chips drawn from
  the owner's projects and tasks.

---

## 6. Tasks (`/tasks`)

**Layout:** title "Tasks", view tabs (Inbox, Today, Upcoming, In progress, Completed), toolbar
(filter by project, priority, due; group by; view toggle List / Board), `primary sm` "New task"
(`C` shortcut).

**List:** task rows grouped (by due date or project); inline add row at the top of each group
("Add task…" input).
**Board:** columns Planned, In progress, Blocked, Completed; drag and drop; keyboard move.

**Task sheet (opens on click):** title (inline edit), status select, priority, due date, project,
dependencies (combobox; cycle rejected with inline error), subtasks checklist, description
(Markdown), comments, event history timeline.
Sheet actions: `ghost icon` "Open in full page", `ghost icon` menu (Duplicate, Convert to project
milestone, Archive, `destructive-ghost` Delete). Edits save automatically with a "Saved" indicator.

**Bulk bar:** "3 selected" · Set status · Set due date · Move to project · `destructive-ghost` Delete.
**Empty per view:** Inbox "Inbox zero", Today "Nothing due today", Completed "Completed tasks
appear here".

---

## 7. Projects (`/projects`)

**Layout:** title, `primary sm` "New project", filter (Active, Paused, Completed, All), sort.
Grid of project cards (3 columns xl): name, objective (2 lines), health pill, progress bar of
milestones, next milestone date, open task count, last activity.
**New project dialog:** name, objective, priority, start and target dates; `secondary` "Cancel",
`primary` "Create project".
**Empty:** "Projects keep your work organised" + `primary` "Create a project".

---

## 8. Project detail (`/projects/[id]`)

**Header:** name (`text-2xl`, inline edit), status select, priority badge, dates, health pill;
actions `secondary sm` "Status report", `ghost icon` menu (Edit details, Pause, Complete, Archive,
`destructive-ghost` Delete).

| Tab        | Content                                                                             | Actions                                                                        |
| ---------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Overview   | Objective, AI summary with sources, next recommended action, risks, recent activity | `ghost sm` "Refresh summary", `secondary sm` "Create task from recommendation" |
| Milestones | Timeline of milestones with progress and due dates                                  | `primary sm` "Add milestone"; row: Edit, Complete, Delete                      |
| Tasks      | Task list filtered to project                                                       | `primary sm` "New task"                                                        |
| Decisions  | Decision log: date, decision, reason, alternatives                                  | `primary sm` "Record decision"                                                 |
| Risks      | Risk rows: likelihood, impact, mitigation                                           | `primary sm` "Add risk"                                                        |
| Documents  | Project knowledge collection                                                        | `primary sm` "Add document"                                                    |
| Memory     | Project memories                                                                    | `ghost sm` "Review candidates"                                                 |
| Activity   | Timeline from real events                                                           | Filter menu                                                                    |

**Status report:** sheet with the generated report, each line with a source chip;
`secondary` "Copy", `primary` "Save to documents".

---

## 9. Memory (`/memory`)

**Layout:** title "Memory", tabs by type (All, Profile, Episodic, Semantic, Project, Procedural),
search, filters (trust, project, status), `secondary sm` "Add memory".
**List:** memory items. Click opens a sheet: content (editable), type, trust, sensitivity, validity
dates, sources, history timeline (each version with who and when).
Sheet actions: `primary` "Save changes", `secondary` "Mark expired", `destructive-ghost` "Delete".
**Banner** when review items exist: "{n} memories need review" + `secondary sm` "Review".

## 10. Memory review (`/memory/review`)

**Layout:** focused queue, one candidate card at a time with its source excerpt and conflicts shown
side by side ("Current: … / Proposed: …").

| Action           | Variant     | Shortcut |
| ---------------- | ----------- | -------- |
| Accept           | `primary`   | `A`      |
| Edit then accept | `secondary` | `E`      |
| Reject           | `secondary` | `R`      |
| Skip             | `ghost`     | `S`      |

**Empty:** "All caught up" with a check icon and `link` "Back to memory".

---

## 11. Knowledge (`/knowledge`)

**Layout:** left list of collections (All documents, Research reports, per project, custom) with
`ghost sm` "New collection"; main area with search (hybrid) and document table: title, type icon,
collection, status, size, added.
Header actions: `secondary sm` "Add URL", `primary sm` "Upload".
**Upload dialog:** drop zone, collection select; per-file progress rows; `primary` "Done".
**Ingestion status:** Queued, Processing (progress), Ready, Failed (`ghost sm` "Retry" and reason),
Unsupported (reason).
**Search results:** passages with highlighted terms, document title, location; click opens document
at that passage.

## 12. Document (`/knowledge/[documentId]`)

**Layout:** reading column with the extracted text, headings outline on the right (xl), metadata
sheet (source, versions, embedding model, added).
Actions: `secondary sm` "Summarize", `secondary sm` "Ask about this", `ghost icon` "Download
original", menu (Move, Re-index, `destructive-ghost` Delete).
Research reports use the same view with a "Sources" section listing every citation with access and
publication dates.

---

## 13a. Shopping research (inside Chat and Knowledge)

**Start:** from chat ("Compare…" chip) or command palette "Research a purchase". Form: what you want,
budget (INR default), must-haves (chips), stores to include. Shows the search-credit estimate.
`secondary` "Cancel", `primary` "Start research".
**Report:** summary recommendation card at top (product, price, why, source chips); comparison table
(desktop) or swipeable product cards (mobile) with price, rating, review count, key specs, pros and cons;
"Review warnings" badges; every value links to its source with the time checked.
Actions: `secondary sm` "Watch price", `ghost sm` "Open product page" (opens the store in a new tab;
Sage never buys), `secondary sm` "Save to knowledge".

## 13b. Shared and imported messages

Share target opens Quick capture with the shared text as "Message from another app". Actions:
`secondary` "Summarize", `secondary` "Draft a reply", `primary` "Save". A drafted reply shows
`primary` "Copy reply" and the note "Sage can't send this for you. Paste it in the app and send it
yourself." Chat export import lives in Knowledge → Upload, labelled "Sensitive".

## 13. Research (inside Chat and Knowledge)

**Start dialog** (from command palette or chat "Research…" chip): topic, depth (Quick / Standard /
Deep), save to collection, optional schedule (monitor weekly). Shows estimate: "About 120,000
tokens · may take 2–6 hours on free limits". `secondary` "Cancel", `primary` "Start research".
**Progress view:** plan card with steps, sources found counter, current step text; `secondary`
"Cancel research".
**Done:** opens report in Document view; notification sent.

---

## 14. Automations (`/automations`)

**List:** table: name, trigger summary, next run, last run status, enabled switch. Header
`primary sm` "New automation". Row menu: Edit, Run now, Duplicate, `destructive-ghost` Delete.
**Templates strip** (when few exist): Daily briefing, Weekly review, Watch a topic, Overdue task
reminder, Pull request digest — each `secondary sm` "Use template".

## 15. Automation editor (`/automations/[id]`)

**Layout:** vertical builder with three numbered sections:

1. **When** — trigger type segmented (Schedule, Event, Condition) and its fields; schedule shows a
   readable preview ("Every weekday at 08:00, your time zone") and next three run times.
2. **If** — optional conditions, added with `ghost sm` "Add condition".
3. **Then** — action (Run agent with instructions, Send briefing, Create task, Notify), permissions
   required (switch list), notification rule.

Side summary card: estimated quota per run, monthly workflow events.
Footer: `secondary` "Test run", `secondary` "Save draft", `primary` "Activate" (or "Save changes"
when active).
**Runs tab:** run rows with status; failures expandable with error and `ghost sm` "Retry".
Paused automatically: warning banner "Paused after 3 failures" + `primary sm` "Resume".

---

## 16. Integrations (`/integrations`)

**Layout:** sections Connected and Available; integration cards grid.
**Card actions:** not connected `primary sm` "Connect"; connected `secondary sm` "Manage";
needs attention: warning pill "Reconnect needed" + `primary sm` "Reconnect".
**Manage sheet:** account, granted scopes (read-only list), tool permissions table (tool, risk
badge, setting: Off / Ask every time / Automatic where allowed — sensitive tools cannot be set to
Automatic and show a lock icon), health (last sync, errors), history; footer `destructive-ghost`
"Disconnect" opening a confirm dialog that lists what will be deleted.
**MCP servers:** card "Add MCP server" → dialog with URL, name, auth; after connecting, a review
list of discovered tools, all off by default; changed tools show "Changed — review needed".

---

## 17. Activity (`/activity`)

**Layout:** title, tabs (All, Agent runs, Tool calls, Workflows, Approvals, Errors), filters (status,
source, date range), timeline grouped by day with run rows. Dead-letter items appear under Errors
with `secondary sm` "Retry".

## 18. Run detail (`/activity/runs/[id]`)

**Header:** status pill, title, trigger, started, duration, tokens, models used, tainted badge
("Read external content") if applicable; actions `secondary sm` "Cancel" (while running),
`secondary sm` "Retry" (failed), `ghost icon` "Copy run ID".
**Body:** step timeline: each step with kind icon, model or tool, duration, tokens, status;
expandable input/output (personal content blurred until clicked "Show"); approvals inline;
errors with category.

---

## 19. Monitoring (`/monitoring`)

**Layout:** stat cards row (Tasks completed this week, Success rate, Median reply start, Approvals
waiting), quota section (meter per provider and resource with reset time), charts (runs per day by
status, latency percentiles, tokens by tier), evaluation section (latest scores by metric with
pass/fail against target; `secondary sm` "Run smoke evaluation" showing its quota cost),
storage meters (database, files, workflow events).
Charts load on demand; every chart has a table toggle for accessibility.

---

## 20. Notifications (`/notifications` and sheet)

Full page mirrors the sheet with filters (type, priority) and rules link. Rules page lists types
with channel switches (In-app, Push, Email), priority threshold, cooldown; quiet hours editor.
Actions: `secondary sm` "Mark all as read"; per item Open, Dismiss, Mute.
Push permission prompt: inline card "Get notified on this device" + `primary sm` "Turn on" (never a
browser prompt on page load).

---

## 21. Settings (`/settings`)

Left sub-navigation (top tabs on mobile). Each section is a stack of cards; changes save per field
with a "Saved" indicator, except dangerous ones.

| Section               | Contents                                                                                                             | Actions                                                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profile               | Name, role, time zone, working hours, answer style                                                                   | Auto-save                                                                                                                                                                    |
| Appearance            | Theme (Light / Dark / System), density (Comfortable / Compact)                                                       | Auto-save                                                                                                                                                                    |
| Sessions and security | Sessions table (device, location, last active, current badge), passkeys                                              | Row `ghost sm` "Revoke"; `secondary` "Sign out other sessions"; `secondary` "Add passkey"                                                                                    |
| Notifications         | Channels, quiet hours, daily limit                                                                                   | Auto-save; `secondary sm` "Send test notification"                                                                                                                           |
| Autonomy              | Level: Suggest only / Act on low-risk internal items; explanation of what each allows                                | Radio, auto-save                                                                                                                                                             |
| Models and data       | Data classes per provider (read-only facts + switches to restrict), paid provider status (Off), quota reserve slider | Auto-save                                                                                                                                                                    |
| Data                  | Export all data; delete categories; delete account                                                                   | `secondary` "Export data"; `destructive-ghost` per category; `destructive` "Delete account" in a danger-zone card requiring re-authentication and typing "delete my account" |

---

## 22. Quick capture (`/capture` and overlay)

Mobile full screen: large text area (`text-md`), type selector chips (Note, Task, Ask Sage),
project chip, `primary lg` "Save" full width. Offline: saved with "Will sync when online" badge.

---

## 23. System pages

| Page                          | Content                                                                    | Actions                                      |
| ----------------------------- | -------------------------------------------------------------------------- | -------------------------------------------- |
| 404                           | "Page not found" + short line                                              | `primary` "Go home"                          |
| Error                         | "Something went wrong on our side." + request ID (mono, copyable)          | `primary` "Try again", `secondary` "Go home" |
| Offline                       | Banner across app: "You're offline. Changes will sync when you reconnect." | None                                         |
| Session expired               | Dialog "Your session ended"                                                | `primary` "Sign in again"                    |
| Maintenance / quota exhausted | Info banner with reset time                                                | `link` "See usage"                           |
