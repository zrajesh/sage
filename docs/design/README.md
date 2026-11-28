# Sage UI design system

The rules every screen, component and button follows. Version 0.1, 2026-11-29.

| Document                                          | Contents                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [00 Principles and rules](00-principles.md)       | Visual direction, the binding UI rules, review checklist                                   |
| [01 Foundations](01-foundations.md)               | Colour, type, spacing, radius, elevation, motion, icons, layout, breakpoints               |
| [02 Components](02-components.md)                 | Every component and every button variant, size and state                                   |
| [03 App shell](03-app-shell.md)                   | Sidebar, top bar, mobile bar, global overlays                                              |
| [04 Screens](04-screens.md)                       | Every page: layout, content, every action, every state                                     |
| [05 Patterns and writing](05-patterns.md)         | Data states, forms, feedback, confirmation, copy, accessibility                            |
| [06 Mobile and desktop](06-mobile-and-desktop.md) | Equal-quality rules, target devices, per-device tuning, every screen on both, verification |

**Status of these rules:** binding for the build. A screen is not done until it passes the
[review checklist](00-principles.md#4-ui-review-checklist).

**Order of authority:** accessibility and security rules first, then these documents, then
component library defaults. Where a library default disagrees, the library is restyled.
