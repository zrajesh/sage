# Design 00: Principles and rules

## 1. Visual direction

**Calm, precise, fast.** Sage is a tool used many times a day. It should feel like a well-made
instrument: quiet neutral surfaces, crisp type, one confident accent colour, and motion that
confirms rather than decorates.

| Quality      | Means                                                                | Does not mean                                                                    |
| ------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Modern       | Clean type, generous but efficient spacing, soft radii, subtle depth | Gradients everywhere, glass blur on every surface, oversized hero text           |
| Professional | Consistent alignment, restrained colour, exact language              | Playful illustrations, emoji in the interface, novelty fonts                     |
| Slick        | Instant feedback, smooth 120–240 ms transitions, keyboard speed      | Long animations, bouncing, parallax, loading spinners where content could stream |
| Trustworthy  | Clear status, visible sources, explicit approvals                    | Hiding what the agent did, vague "something went wrong"                          |

**Signature details** that give Sage its identity:

1. A single violet accent used sparingly: primary actions, focus, the agent's live activity.
2. The **activity line**: a thin animated accent line under the top bar while the agent works.
3. **Source chips**: small rounded chips on every claim that came from a memory, document, email
   or page.
4. Monospace (Geist Mono) for IDs, times, counts, keyboard keys and tool names.
5. Dark mode is designed first-class, not inverted.

## 2. Binding rules

These are requirements. Breaking one needs a written reason in the pull request.

**Tokens**

1. Use only design tokens for colour, spacing, radius, shadow, type and motion. No raw hex, pixel or
   millisecond values in components. A lint rule fails on raw colour values.
2. Every colour pairing meets WCAG 2.2 AA: 4.5:1 for text, 3:1 for large text, icons and borders
   that carry meaning. Checked automatically in both themes.

**Layout** 3. Everything sits on the 4 px grid. 4. Text content is never wider than 720 px (chat, documents, reports). Tables and boards may use the
full width. 5. **Mobile and desktop are equally first-class.** Every screen is designed for both and must look
excellent on both, following [06 Mobile and desktop](06-mobile-and-desktop.md). Works from 320 px
to 2560 px with no horizontal page scroll.

**Hierarchy** 6. At most **one primary button per region** (page header, dialog, card, form). 7. Page titles use one size everywhere (`text-2xl`, semibold). Section titles `text-lg`. 8. No more than three text sizes in one card.

**Behaviour** 9. Every interactive element has hover, active, focus-visible and disabled states; async ones also
loading. 10. Every data surface has five states: loading, data, empty, error, refreshing ([patterns](05-patterns.md#1-data-states)). 11. Every action gives feedback within 100 ms (pressed state, optimistic change or progress). 12. Destructive actions are never one click from the main path; they confirm or offer undo. 13. Approvals are never optimistic and never the default focus. 14. Anything over 1 second shows progress; anything over 10 seconds runs in the background with a
link.

**Access** 15. Fully usable by keyboard; visible focus ring on every focusable element. 16. Touch targets at least 44 × 44 px on touch devices. 17. Colour is never the only signal: status always has an icon or text too. 18. Motion respects `prefers-reduced-motion`.

**Content** 19. Interface text follows [writing rules](05-patterns.md#6-writing): sentence case, verbs on
buttons, no jargon. 20. No emoji, mascots or stock illustrations. Empty states use one line icon and short text.

**Performance** 21. Two font families at most, self-hosted variable fonts, no third-party font or icon requests. 22. Animation with CSS only. Heavy visual libraries (charts, editors, syntax highlighting) load
on demand. Route budgets from the frontend architecture apply.

## 3. Component library approach

shadcn/ui components are copied into the repository and **restyled** to these tokens. Radix
primitives supply accessibility behaviour. Icons are Lucide, 16 px and 20 px, stroke 1.75.
New components are added to [02 Components](02-components.md) before use.

## 4. UI review checklist

Run on every screen at every width in [06 Mobile and desktop](06-mobile-and-desktop.md#2-target-devices-and-widths),
light and dark, with synthetic data.

| #   | Check                                                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Uses only tokens; passes the colour-contrast test                                                                                                                        |
| 2   | Matches the screen spec: regions, actions, button variants                                                                                                               |
| 3   | One primary action per region                                                                                                                                            |
| 4   | Loading, empty, error, refreshing states seen and correct                                                                                                                |
| 5   | Long text, missing data and 0 / 1 / 1,000 items handled (truncation, wrapping, virtualization)                                                                           |
| 6   | Keyboard: tab order logical, all actions reachable, Escape closes overlays, focus returns                                                                                |
| 7   | Screen reader: landmarks, labels, live regions for streaming and toasts                                                                                                  |
| 8   | Touch targets 44 px; no hover-only actions on touch                                                                                                                      |
| 9   | Reduced motion respected                                                                                                                                                 |
| 10  | No layout shift when data loads (skeletons match final size)                                                                                                             |
| 11  | Text follows writing rules                                                                                                                                               |
| 12  | Automated accessibility scan passes with no violations                                                                                                                   |
| 13  | Mobile layout matches its row in [06 section 5](06-mobile-and-desktop.md#5-every-screen-both-form-factors); thumb-reachable primary action; keyboard never covers inputs |
| 14  | Both review questions answered yes: excellent as a phone screenshot and as a large-desktop screenshot                                                                    |

Screenshots made for review use synthetic data, stay local, and are never committed.
