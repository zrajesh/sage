# Design 02: Components

Every component lists its variants, sizes and states. "All states" means default, hover, active
(pressed), focus-visible and disabled. Focus ring for every component: 2 px `--ring` with 2 px offset
in `--bg`.

## 1. Button

### Variants

| Variant             | Look                                                 | Use                                                             | Never                                      |
| ------------------- | ---------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------ |
| `primary`           | `--accent` fill, `--accent-fg` text                  | The single main action of a region: Send, Save, Approve, Create | More than one per region                   |
| `secondary`         | `--surface` fill, `--border-strong` border, `--text` | Other actions next to a primary: Cancel, Edit, Export           | As the only action when it is the main one |
| `ghost`             | No fill or border; `--surface-2` on hover            | Toolbars, row actions, low-emphasis actions                     | For a destructive action                   |
| `destructive`       | `danger` fill, white text                            | Confirming deletion, revoking, rejecting an approval            | On a page before a confirmation            |
| `destructive-ghost` | `danger` text, soft danger on hover                  | Opening a delete confirmation from a menu or row                | Executing deletion directly                |
| `link`              | Accent text, underline on hover                      | Inline navigation inside text                                   | Standalone actions                         |

### Sizes

| Size           | Height          | Text            | Icon | Use                                           |
| -------------- | --------------- | --------------- | ---- | --------------------------------------------- |
| `sm`           | 28 px           | `text-sm` 500   | 14   | Table rows, chips, dense toolbars             |
| `md` (default) | 32 px           | `text-sm` 500   | 16   | Most actions                                  |
| `lg`           | 40 px           | `text-base` 500 | 18   | Sign-in, onboarding, dialog primary on mobile |
| `icon`         | 32 × 32 (sm 28) | —               | 16   | Icon-only actions, with tooltip and label     |

On touch devices every size gets an invisible 44 px hit area.

### States

| State                    | Change                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------- |
| Hover                    | Primary `--accent-hover`; secondary and ghost `--surface-2`; 120 ms                     |
| Active                   | Translate Y 0.5 px, slightly darker fill                                                |
| Focus-visible            | Ring as above                                                                           |
| Disabled                 | 50% opacity, no pointer events; a tooltip explains why if not obvious                   |
| Loading                  | Spinner replaces the leading icon; label stays; width fixed; not clickable; `aria-busy` |
| Success flash (optional) | Check icon for 1.2 s after save actions, then back                                      |

### Rules

- Label is a verb or verb + noun: "Save changes", "Approve and send", "Connect GitHub". Never
  "OK", "Submit", "Yes".
- Order in a group: primary last on desktop (right), first and full width on mobile (top).
- Keyboard hints shown in tooltips (for example `⌘ Enter`).
- Leading icon optional; trailing icon only for menus (chevron) and external links (arrow-up-right).
- A button that opens a menu shows a chevron.

## 2. Inputs and forms

| Component            | Spec                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Text input           | 32 px (36 on touch), `radius-sm`, `--surface`, 1 px `--border-strong`; hover border darker; focus ring; error: danger border and message below |
| Textarea             | Auto-grows to 8 lines, then scrolls                                                                                                            |
| Select               | Trigger like input with chevron; list as menu; type-ahead                                                                                      |
| Combobox             | Searchable select with create option ("Create project 'X'")                                                                                    |
| Checkbox             | 16 px box, `radius-sm`; accent when checked; indeterminate state                                                                               |
| Radio                | 16 px circle; use for 2–5 visible choices                                                                                                      |
| Switch               | 32 × 18; accent when on; label on the left; takes effect immediately                                                                           |
| Date and time picker | Calendar popover; typed input accepted ("tomorrow 5pm"); shows owner time zone                                                                 |
| Slider               | Only for continuous values (limits); always paired with a number input                                                                         |
| File drop zone       | Dashed `--border-strong`, `radius-md`; drag-over state accent border and soft accent fill; lists accepted types and size                       |
| Search field         | Leading search icon, clear button, `⌘ K` hint only in global search                                                                            |
| Field layout         | Label above (text-sm 500), optional help text below label in `--text-muted`, error replaces help                                               |

Validation on blur and on submit, never on each keystroke for empty fields. Required fields are
the default; optional ones are marked "(optional)".

## 3. Display

| Component    | Spec                                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Card         | `--surface`, border, `radius-md`, padding 16/20. Header: title `text-base` 600, optional description, actions top-right as ghost buttons                           |
| Stat card    | Label `text-sm` muted, value `text-xl` tabular, optional trend text; no sparkline unless it adds meaning                                                           |
| Badge        | `text-xs` 500, height 20, `radius-sm`; variants neutral, accent, success, warning, danger, info (soft colours)                                                     |
| Status pill  | Dot or icon + label: Running, Waiting for approval, Waiting for quota, Completed, Failed, Cancelled, Paused                                                        |
| Source chip  | Height 20, `radius-sm`, `--surface-2`, icon by source type (memory, document, email, page, repository, calendar) + short title; opens the source in the side panel |
| Avatar       | Circle 24/32; initials fallback; Sage itself uses its logo mark                                                                                                    |
| Kbd          | Mono `text-xs`, `--surface-2`, border, `radius-sm`                                                                                                                 |
| Tooltip      | `text-xs`, `--text` on inverted surface, 400 ms delay, never contains actions                                                                                      |
| Code block   | Mono `text-sm`, `--surface-2`, `radius-md`, copy button top-right, language label                                                                                  |
| Diff view    | Added and removed lines with success and danger soft backgrounds and +/− markers                                                                                   |
| Progress bar | 4 px, `radius-full`; determinate or indeterminate                                                                                                                  |
| Quota meter  | Progress bar + "1,240 of 200,000 tokens today" + reset time; warning at 70%, danger at 90%                                                                         |
| Timeline     | Vertical line, icon nodes, time in mono, grouped by day                                                                                                            |
| Empty state  | 20 px icon in soft circle, title `text-base` 600, one sentence, one primary or secondary action                                                                    |
| Skeleton     | `--surface-2` blocks matching final layout, shimmer                                                                                                                |
| Divider      | 1 px `--border`                                                                                                                                                    |

## 4. Lists and tables

| Component            | Spec                                                                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List row             | 40 px (dense 36), padding 12, hover `--surface-2`, selected `--surface-3` with 2 px accent bar on the left; row actions appear on hover/focus on desktop, always via "More" menu on touch |
| Table                | Header `text-xs` 500 uppercase-free, muted, sticky; rows 40 px; numbers right-aligned tabular; sortable columns show arrow; column widths stable while loading                            |
| Board column (tasks) | Header with count; cards 8 px apart; drag handle on hover; keyboard move with menu                                                                                                        |
| Pagination           | "Load more" button or infinite scroll with sentinel; never page numbers for append-heavy data                                                                                             |
| Virtualization       | Past about 1,000 rows                                                                                                                                                                     |
| Bulk selection       | Checkbox column; selection bar slides up with count and actions                                                                                                                           |

## 5. Navigation

| Component           | Spec                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| Sidebar item        | 32 px, icon 16 + label `text-sm` 500; active: `--accent-soft` fill, `--accent-soft-fg` text; count badge right |
| Tabs                | Underline style: 2 px accent indicator, `text-sm` 500; overflow scrolls horizontally                           |
| Segmented control   | 2–4 options, `--surface-2` track, selected `--surface` with level 1 shadow                                     |
| Breadcrumb          | `text-sm` muted, chevrons, last item `--text`                                                                  |
| Back link           | One-level breadcrumb on detail screens: `← Parent`, `text-sm` muted, 44 px tall on touch (`BackLink`)          |
| Bottom bar (mobile) | 56 px + safe area; 5 items, icon 20 + label `text-xs`; active accent                                           |

## 6. Overlays

| Component       | Spec                                                                                                                                                                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dialog          | Width 480 (sm), 640 (md); `radius-lg`; level 3; title, description, body, footer actions right; Escape and overlay click close unless work would be lost; focus trapped and returned                                                                                                                                   |
| Confirm dialog  | Title states the outcome ("Delete project?"), body states consequences and what is kept; destructive primary "Delete project"; cancel focused by default; while the action runs the primary shows a spinner and the dialog cannot be dismissed; afterwards focus moves to the section heading when the trigger is gone |
| Sheet           | Right side 400 px on desktop, bottom on mobile with drag handle; for details and editing without leaving context                                                                                                                                                                                                       |
| Popover         | Level 2, `radius-md`, 8 px offset                                                                                                                                                                                                                                                                                      |
| Dropdown menu   | 32 px items, icon + label + shortcut; groups with dividers; destructive items at bottom in danger text                                                                                                                                                                                                                 |
| Command palette | 640 px, top 20% of viewport; search input 48 px; grouped results (Actions, Navigate, Conversations, Tasks, Projects, Memory, Documents); arrow keys, Enter, `⌘ Enter` for secondary action                                                                                                                             |
| Toast           | Bottom-right desktop, top on mobile; 360 px; icon, title, optional description, optional action (Undo, View); auto-dismiss 5 s (errors stay until closed); max 3 stacked                                                                                                                                               |
| Banner          | Full-width bar inside a page for persistent conditions (offline, quota exhausted, integration disconnected); dismissible only when the condition is informational                                                                                                                                                      |

## 7. Sage-specific components

| Component                        | Spec                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Chat message (owner)**         | Right-aligned bubble on desktop is avoided; messages are full-width blocks. Owner messages: `--surface-2`, `radius-lg`, `text-md`. Hover shows time, copy, edit-and-resend                                                                                                                                                             |
| **Chat message (Sage)**          | No bubble; `text-md` Markdown on `--bg`; leading Sage mark; footer on hover: copy, retry, model and token count (mono `text-xs`), feedback thumbs                                                                                                                                                                                      |
| **Thinking / working indicator** | Activity line + status text ("Searching memory…", "Reading 3 documents…") updated from stream events; never fake progress                                                                                                                                                                                                              |
| **Tool call block**              | Collapsible row inside a reply: icon by tool category, tool name (mono), target, status pill, duration. Expanded: input and result summary; untrusted results labelled "From external content"                                                                                                                                         |
| **Plan card**                    | Numbered steps with status icon each, current step highlighted, completion criteria on expand; "Run in background" secondary action                                                                                                                                                                                                    |
| **Approval card**                | Warning-soft header "Approval needed", risk badge, action sentence ("Send email to …"), full input in a read-only block (diff for edits), "Read untrusted sources" list if tainted, expiry countdown. Actions: `secondary` "Reject", `secondary` "Edit", `primary` "Approve" (not autofocused). Expired: disabled with "Expired" badge |
| **Citation**                     | Superscript number in text linking to a source chip list under the message                                                                                                                                                                                                                                                             |
| **Composer**                     | `radius-lg`, level 1, auto-grow textarea, attach button, project context selector, model tier indicator, send button (`primary` icon, `⌘ Enter`); turns into Stop button (`secondary` with square icon) while streaming                                                                                                                |
| **Memory item**                  | Content text, type badge, trust badge (Stated by you / Observed / Inferred), source chips, validity dates; actions: Edit, History, Delete                                                                                                                                                                                              |
| **Task row**                     | Checkbox (completes with strike animation 180 ms and undo toast), title, project chip, due date (danger if overdue), priority icon, assignee none; click opens sheet                                                                                                                                                                   |
| **Project health pill**          | On track / At risk / Stale / Blocked with matching status colours and reason tooltip                                                                                                                                                                                                                                                   |
| **Run row**                      | Status pill, title, trigger (chat, schedule, event), started time, duration, tokens; click opens run detail                                                                                                                                                                                                                            |
| **Notification item**            | Priority dot, title, why-sent line, time, actions (Open, Dismiss, Mute this type)                                                                                                                                                                                                                                                      |
| **Integration card**             | Logo (monochrome by default), name, status pill, account, scopes summary, last sync; actions Connect / Manage / Disconnect                                                                                                                                                                                                             |
| **Quota indicator**              | In top bar: small ring showing the most-used daily quota; popover with all providers and reset times                                                                                                                                                                                                                                   |
