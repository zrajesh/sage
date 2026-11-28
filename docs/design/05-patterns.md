# Design 05: Patterns and writing

## 1. Data states

| State      | Look                                                                             | Rule                                                                                                                   |
| ---------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Loading    | Skeleton matching the final layout                                               | Show after 150 ms to avoid flicker; never a full-page spinner                                                          |
| Data       | Content                                                                          | —                                                                                                                      |
| Empty      | Empty-state component: icon, title, one sentence, one action                     | Distinct from "no results": a filtered empty state says "No tasks match these filters" with `ghost sm` "Clear filters" |
| Error      | Inline error block: danger icon, plain cause, request ID, `secondary sm` "Retry" | Never hide existing content behind an error; show a banner over stale data instead                                     |
| Refreshing | Existing content stays; small spinner in the section header                      | Never blank stale content                                                                                              |

Extra states where relevant: **offline** (banner, writes queued), **quota waiting** (info banner
with reset time), **permission needed** (card explaining the missing connection with "Connect").

## 2. Forms

- One column, labels above, 560 px wide.
- Primary action at the bottom-right (desktop) or full width (mobile); disabled only while
  submitting, never because of validation (show errors instead).
- Unsaved changes: leaving prompts "Discard changes?".
- Long forms are split into cards with headings, not wizards, except onboarding.
- Inline edit (titles, fields in sheets): click or Enter to edit, Enter to save, Esc to cancel,
  saves on blur.

## 3. Feedback

| Event                   | Feedback                                                    |
| ----------------------- | ----------------------------------------------------------- |
| Saved automatically     | "Saved" muted text with check, fades after 2 s              |
| Created                 | Toast "Task created" with `View` action                     |
| Deleted                 | Toast "Project deleted" with `Undo` for 8 s when reversible |
| Background work started | Toast "Research started" with `View progress`               |
| Failed action           | Toast with error and `Retry`; stays until closed            |
| Long work               | Progress inline; activity line                              |

## 4. Confirmation and undo

| Action                                              | Pattern                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| Reversible internal change (complete task, archive) | Do it, toast with Undo                                             |
| Delete a record                                     | Undo toast if soft-reversible within 8 s; otherwise confirm dialog |
| Delete many, delete project, disconnect integration | Confirm dialog listing consequences                                |
| Delete account or all data                          | Danger-zone card, re-authentication, typed confirmation            |
| External or sensitive action by the agent           | Approval card                                                      |

## 5. Agent transparency

- Always show what Sage is doing now, in words from real events.
- Every factual claim from stored or external data has a source chip.
- Distinguish in replies: **Done** (verified), **Assumed**, **Not done** sections when a task has
  multiple parts.
- Show model tier and tokens on demand, not by default.
- Content from external sources is labelled "From external content" wherever it is displayed.

## 6. Writing

- Sentence case everywhere ("New project", not "New Project").
- Buttons: verb first, specific ("Approve and send", "Disconnect GitHub").
- Address the owner as "you"; Sage speaks as "I" only inside chat replies.
- Plain words: "Waiting for your approval", not "Pending HITL authorization".
- Errors say what happened and what to do: "Couldn't reach Gmail. Check the connection and try
  again." Never blame the user; never show stack traces.
- Times: relative within 24 hours ("in 2 hours", "5 min ago"), otherwise "Mon 2 Dec, 14:30";
  owner time zone; tooltip with exact time.
- Numbers: thousands separators, units ("1,240 tokens").
- No exclamation marks, no emoji, no filler ("Oops", "Awesome").

## 7. Accessibility

- Landmarks: header, nav, main, complementary (right panel).
- Streaming replies: one polite live region announcing "Sage is replying" and "Reply complete";
  tool and approval events announced politely; errors assertively.
- Dialogs and sheets trap focus and return it to the trigger.
- Every icon-only control has `aria-label`; decorative icons are hidden.
- Charts have a table alternative; colour pairs pass contrast in both themes.
- Text resizes to 200% without loss; layout reflows at 320 px.
- Drag-and-drop always has a keyboard and menu alternative.

## 8. Responsive behaviour

| Element        | Desktop           | Mobile                                                     |
| -------------- | ----------------- | ---------------------------------------------------------- |
| Side panels    | Docked or overlay | Bottom sheets                                              |
| Tables         | Full columns      | Card list with the 3 most important fields                 |
| Row actions    | Hover or focus    | "More" menu button always visible                          |
| Dialogs        | Centred           | Full-height sheet                                          |
| Primary action | In header         | Header, or floating 56 px button for "New" on list screens |
