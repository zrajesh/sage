# Design 06: Mobile and desktop, equal quality

Sage is used on a phone as much as on a computer. **Mobile is not a shrunk desktop and desktop is
not a stretched phone.** Each screen is designed twice, once per form factor, from the same
components, and both must look and feel excellent. A screen that is good on one and merely usable on
the other is not done.

## 1. Binding rules

1. **Design both, then build.** Every screen spec in [04 Screens](04-screens.md) is read together
   with its mobile row in section 5 below. Neither layout is derived by squeezing the other.
2. **Same capability.** Every action available on desktop is available on mobile, in at most one
   extra tap. Nothing is "desktop only".
3. **Thumb first on mobile.** Primary actions sit in the bottom half of the screen or in the bottom
   bar; destructive actions sit away from them.
4. **Space well on desktop.** Wide screens use the extra room for context (side panels, two
   panes), not for wider text lines or bigger cards.
5. **No horizontal scrolling** of the page at any width from 320 px to 2560 px. Only tables,
   code blocks and tab bars may scroll sideways inside themselves, with a fade at the edge.
6. **No hover-only anything.** Every hover affordance has a visible touch equivalent.
7. **Touch targets** at least 44 × 44 px with 8 px between adjacent targets on touch devices.
8. **Native feel on mobile:** safe-area insets respected, no 300 ms tap delay, no accidental text
   selection on controls, momentum scrolling, sticky headers that do not jump, and the keyboard
   never covers the focused field or the send button.
9. **Same visual quality.** Typography, spacing rhythm, motion and polish are tuned per form
   factor (section 3), not just inherited.
10. **Performance is judged on the phone.** Budgets are measured on a mid-range Android with
    throttling; a screen that is smooth only on a laptop fails.

## 2. Target devices and widths

Every screen is checked at all of these:

| Class                           | Width × height            | Represents                          |
| ------------------------------- | ------------------------- | ----------------------------------- |
| Small phone                     | 360 × 740                 | Compact Android, smallest supported |
| Phone                           | 390 × 844                 | Typical iPhone                      |
| Large phone                     | 430 × 932                 | Large iPhone or Android             |
| Tablet portrait                 | 768 × 1024                | Small tablet                        |
| Tablet landscape / small laptop | 1024 × 768 and 1280 × 800 |                                     |
| Desktop                         | 1440 × 900                | Main desktop design target          |
| Large desktop                   | 1920 × 1080               | Extra panels docked                 |

Also: landscape phone (844 × 390) must remain usable; 200% browser zoom on desktop must reflow
without loss.

## 3. Per form factor tuning

| Aspect            | Mobile                                                                 | Desktop                           |
| ----------------- | ---------------------------------------------------------------------- | --------------------------------- |
| Base text         | 15 px interface, 16 px content and inputs                              | 14 px interface, 16 px content    |
| Control height    | 44 px                                                                  | 32 px                             |
| List row height   | 56 px, primary text + secondary line                                   | 40 px, single line with columns   |
| Page padding      | 16 px                                                                  | 32 px                             |
| Page title        | 22 px in a large title that collapses into the 52 px top bar on scroll | 24 px static                      |
| Navigation        | Bottom bar + "More" sheet                                              | Sidebar                           |
| Secondary content | Sheets from bottom (half and full height, drag to resize)              | Docked right panel or popover     |
| Dialogs           | Full-height or bottom sheets                                           | Centred dialog                    |
| Menus             | Bottom action sheet with large rows                                    | Dropdown                          |
| Creating          | Floating 56 px "New" button on list screens                            | Header button + keyboard shortcut |
| Density           | Comfortable only                                                       | Comfortable or Compact (setting)  |
| Motion            | Sheets slide 240 ms; tap feedback via pressed state                    | 180 ms popovers; hover states     |

## 4. Mobile interaction patterns

| Pattern            | Rule                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Swipe on list rows | Task: swipe right to complete, left for more actions; always duplicated by the row menu; undo toast                                    |
| Pull to refresh    | On Home, Tasks, Activity, Notifications; shows the refreshing state, not a blank screen                                                |
| Long press         | Opens the row action sheet (same as "More")                                                                                            |
| Back               | System back and edge swipe close sheets first, then navigate; scroll position restored                                                 |
| Keyboard           | Composer and forms stay above the on-screen keyboard (`visualViewport`); Enter inserts a newline in chat on mobile, send is the button |
| Viewport height    | Use dynamic viewport units so bars do not overlap content when browser chrome shows or hides                                           |
| Installed app      | Standalone display, themed status bar, splash colours from tokens, works from the home screen; share target opens Quick capture        |
| Haptics            | Not used (unsupported on iOS web); visual feedback only                                                                                |
| Orientation        | Portrait first; landscape keeps the composer and content usable                                                                        |

## 5. Every screen, both form factors

| Screen            | Desktop (1440)                                                    | Mobile (390)                                                                                                                                                             |
| ----------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign in           | Centred 400 px card on a calm background with soft accent glow    | Full-screen, content vertically centred, buttons full width near the bottom                                                                                              |
| Onboarding        | Centred 560 px, step dots, actions in a row                       | One question per screen, sticky bottom action bar with Back and Continue, progress bar at top                                                                            |
| Home              | Two-column card grid, briefing full width                         | Single column; briefing collapsed to summary + "Read briefing"; horizontal snap carousel for approvals; sections in a fixed order with sticky section headers            |
| Chat list         | Two panes: list 300 px + conversation                             | List only; tapping opens the conversation full screen                                                                                                                    |
| Conversation      | 720 px reading column, right panel for sources and run details    | Full width with 16 px padding; composer docked above keyboard; sources and tool details open in bottom sheets; approval card actions full width stacked (Approve bottom) |
| Tasks             | List or board with toolbar and filters; task opens in right sheet | List view only (board becomes status tabs); filters in a sheet; swipe actions; task opens full-height sheet; floating "New task"                                         |
| Projects          | 3-column card grid                                                | Single-column cards with health pill and progress                                                                                                                        |
| Project detail    | Header + underline tabs + content                                 | Collapsing header; tabs as scrollable chips; Status report in full sheet                                                                                                 |
| Memory            | Table-like list with filters inline; item opens sheet             | Card list, filters in sheet, item opens full-height sheet                                                                                                                |
| Memory review     | Card with source and conflict side by side, keyboard shortcuts    | Card stack with current vs proposed stacked vertically; large Accept / Reject buttons in bottom bar                                                                      |
| Knowledge         | Collections sidebar + document table                              | Collections as chips at top; documents as cards; upload from file picker and camera roll                                                                                 |
| Document          | Reading column + outline panel                                    | Reading column; outline in a sheet from a top-bar button                                                                                                                 |
| Research          | Dialog to start; progress as plan card                            | Full-screen start form; progress card on Chat and Home                                                                                                                   |
| Automations       | Table with switches                                               | Cards with name, trigger summary, next run and switch                                                                                                                    |
| Automation editor | Builder with side summary card                                    | Single column builder; summary pinned as a collapsible bar above the bottom actions                                                                                      |
| Integrations      | Card grid; manage in right sheet                                  | Card list; manage in full-height sheet                                                                                                                                   |
| Activity          | Timeline with tabs and filters                                    | Timeline; tabs as chips; filters in a sheet                                                                                                                              |
| Run detail        | Header + step timeline with expandable rows                       | Compact header; steps as cards; input/output in sheets                                                                                                                   |
| Monitoring        | Stat row, charts in a grid                                        | Stat cards in a 2 × 2 grid; charts full width, one per row, with table toggle                                                                                            |
| Notifications     | Sheet from top bar or full page                                   | Full screen from top bar; swipe to dismiss                                                                                                                               |
| Settings          | Sub-navigation on the left, cards on the right                    | Settings list screen; each section opens as its own screen                                                                                                               |
| Quick capture     | Centred overlay 560 px                                            | Full screen, large text field, Save in bottom bar                                                                                                                        |
| Command palette   | Centred 640 px                                                    | Full screen with search at top and keyboard open                                                                                                                         |
| System pages      | Centred content                                                   | Centred content, actions full width                                                                                                                                      |

## 6. Verification

| Check                              | How                                                                                                                     | When                                                         |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Layout at every width in section 2 | Playwright screenshots, both themes, synthetic data; compared against the previous approved images to catch regressions | Every UI change                                              |
| Touch targets and spacing          | Automated check of interactive element sizes on mobile widths                                                           | Every UI change                                              |
| No horizontal overflow             | Automated check of page scroll width at every width                                                                     | Every UI change                                              |
| Keyboard over inputs               | Playwright with mobile emulation and on-screen keyboard viewport                                                        | Chat, forms                                                  |
| Phone performance                  | Lighthouse with mid-range mobile throttling; LCP, INP, CLS budgets                                                      | Each phase                                                   |
| Real devices                       | iPhone Safari and Android Chrome, installed and in browser                                                              | After deployment, listed under "needs deployment" until done |

Screenshots stay local and are never committed.

## 7. Review question

Before a screen is accepted, both answers must be yes:

1. Would this look excellent in a screenshot on a phone?
2. Would this look excellent in a screenshot on a large desktop monitor?
