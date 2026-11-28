# Design 03: App shell

## 1. Desktop layout (lg and above)

```text
┌────────────┬───────────────────────────────────────────────┬──────────────┐
│ Sidebar    │ Top bar: breadcrumb · search ⌘K · quota ·     │              │
│ 240 px     │          approvals · notifications · capture  │ Right panel  │
│            ├───────────────────────────────────────────────┤ 360 px       │
│            │ (activity line while agent works)             │ (xl docked,  │
│            │                                               │  lg overlay) │
│            │ Page content                                  │              │
└────────────┴───────────────────────────────────────────────┴──────────────┘
```

## 2. Sidebar

| Part           | Content                                                                   |
| -------------- | ------------------------------------------------------------------------- |
| Header         | Sage mark + "Sage"; collapse button (`ghost icon`, `⌘ \`)                 |
| Primary action | `primary md` full width "New chat" (`⌘ N`)                                |
| Navigation     | Home, Chat, Tasks, Projects, Memory, Knowledge, Automations, Activity     |
| Pinned         | Up to 5 pinned projects or conversations, drag to reorder                 |
| Recent         | Last 8 conversations, "View all" link                                     |
| Footer         | Integrations, Settings, avatar menu (theme, keyboard shortcuts, sign out) |

Counts shown as badges: Tasks (due today), Memory (items to review), Activity (failures).
Collapsed state: 56 px icon rail with tooltips.

## 3. Top bar

48 px, `--bg` with bottom border; blurred when content scrolls under it.

| Element         | Spec                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------- |
| Breadcrumb      | Current location; truncates from the middle                                                    |
| Search          | Button styled as input "Search or ask… ⌘K", opens the command palette                          |
| Quota indicator | Ring; warning/danger colours by threshold; popover details                                     |
| Approvals       | `ghost icon` with count badge; opens approvals sheet; badge pulses once when a new one arrives |
| Notifications   | `ghost icon` bell with unread dot; opens notifications sheet                                   |
| Quick capture   | `secondary sm` "Capture" with plus icon (`⌘ ⇧ K`)                                              |

The **activity line** (2 px) runs under the top bar whenever any run is active; clicking the top bar
area near it shows a popover of running work.

## 4. Mobile layout (below 640 px)

- Top bar 52 px: page title, search icon, approvals icon with count, avatar.
- Bottom bar: Home, Chat, Tasks, Capture (centre, accent filled circle 44 px), More.
- "More" opens a sheet: Projects, Memory, Knowledge, Automations, Activity, Integrations, Settings.
- Sheets replace side panels and dialogs larger than the screen.
- Respect safe-area insets; the composer sits above the keyboard.

## 5. Global overlays

| Overlay             | Trigger                               | Content                                                                                               |
| ------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Command palette     | `⌘ K`, search button                  | Navigate, actions (New chat, New task, Capture, Toggle theme, Start research…), search across records |
| Quick capture       | `⌘ ⇧ K`, Capture button, share target | Text field, type selector (Note, Task, Ask Sage), optional project; `primary` "Save" (`⌘ Enter`)      |
| Approvals sheet     | Top bar                               | Pending approval cards, newest first; empty: "Nothing waiting for you"                                |
| Notifications sheet | Top bar                               | Tabs All / Unread; notification items; "Mark all as read" `ghost sm`                                  |
| Keyboard shortcuts  | `?`                                   | Dialog listing shortcuts by area                                                                      |

## 6. Keyboard shortcuts

| Keys                             | Action                                                     |
| -------------------------------- | ---------------------------------------------------------- |
| `⌘ K`                            | Command palette                                            |
| `⌘ N`                            | New chat                                                   |
| `⌘ ⇧ K`                          | Quick capture                                              |
| `⌘ Enter`                        | Send / save in the focused form                            |
| `Esc`                            | Close overlay, stop editing; in chat while streaming, stop |
| `G` then `H`, `C`, `T`, `P`, `M` | Go to Home, Chat, Tasks, Projects, Memory                  |
| `J` / `K`                        | Next / previous row in lists                               |
| `X`                              | Select row                                                 |
| `E`                              | Edit selected                                              |
| `?`                              | Shortcut help                                              |

Shortcuts never fire while typing in a field (except `⌘` combinations and `Esc`).
