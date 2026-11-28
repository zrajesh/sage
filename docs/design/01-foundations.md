# Design 01: Foundations

Tokens are CSS custom properties exposed to Tailwind 4 through `@theme`. Values below are the
starting set; phase 0 verifies every text and border pairing with an automated contrast test and
adjusts lightness only, never hue, if one fails.

## 1. Colour

Colours are in OKLCH. Neutrals carry a faint violet tint (hue 286) so the accent feels native.

### Neutral and surface tokens

| Token             | Use                              | Light                       | Dark                     |
| ----------------- | -------------------------------- | --------------------------- | ------------------------ |
| `--bg`            | App background                   | `oklch(0.985 0.002 286)`    | `oklch(0.145 0.005 286)` |
| `--surface`       | Cards, panels, inputs            | `oklch(1 0 0)`              | `oklch(0.18 0.006 286)`  |
| `--surface-2`     | Hover rows, sidebar, code blocks | `oklch(0.967 0.003 286)`    | `oklch(0.215 0.007 286)` |
| `--surface-3`     | Pressed, selected rows           | `oklch(0.94 0.005 286)`     | `oklch(0.25 0.008 286)`  |
| `--overlay`       | Behind dialogs                   | `oklch(0.2 0.01 286 / 0.4)` | `oklch(0 0 0 / 0.6)`     |
| `--border`        | Dividers, card borders           | `oklch(0.915 0.005 286)`    | `oklch(0.28 0.008 286)`  |
| `--border-strong` | Input borders                    | `oklch(0.62 0.01 286)`      | `oklch(0.55 0.01 286)`   |
| `--text`          | Primary text                     | `oklch(0.21 0.006 286)`     | `oklch(0.965 0.003 286)` |
| `--text-muted`    | Secondary text                   | `oklch(0.47 0.012 286)`     | `oklch(0.72 0.012 286)`  |
| `--text-subtle`   | Placeholders, disabled           | `oklch(0.55 0.01 286)`      | `oklch(0.6 0.01 286)`    |

`--text-subtle` is for non-essential text only; it is not used for anything the user must read.

### Accent

| Token              | Use                           | Light                  | Dark                   |
| ------------------ | ----------------------------- | ---------------------- | ---------------------- |
| `--accent`         | Primary buttons, links, focus | `oklch(0.53 0.2 285)`  | `oklch(0.68 0.17 285)` |
| `--accent-hover`   | Hover                         | `oklch(0.48 0.21 285)` | `oklch(0.73 0.15 285)` |
| `--accent-fg`      | Text on accent                | `oklch(0.99 0 0)`      | `oklch(0.16 0.02 285)` |
| `--accent-soft`    | Selected nav, accent badges   | `oklch(0.95 0.03 285)` | `oklch(0.27 0.06 285)` |
| `--accent-soft-fg` | Text on soft accent           | `oklch(0.42 0.18 285)` | `oklch(0.85 0.08 285)` |
| `--ring`           | Focus ring                    | `--accent` at 100%     | `--accent` at 100%     |

### Status

Each status has a solid colour (icons, dots), a soft background and soft-background text.

| Status    | Solid light / dark                              | Meaning                       |
| --------- | ----------------------------------------------- | ----------------------------- |
| `success` | `oklch(0.55 0.14 155)` / `oklch(0.72 0.15 155)` | Completed, connected, passed  |
| `warning` | `oklch(0.62 0.15 70)` / `oklch(0.8 0.14 80)`    | Waiting, expiring, near quota |
| `danger`  | `oklch(0.55 0.2 27)` / `oklch(0.7 0.18 25)`     | Failed, destructive, rejected |
| `info`    | `oklch(0.55 0.13 245)` / `oklch(0.72 0.12 245)` | Running, informational        |

Soft variants: lightness 0.96 (light) / 0.25 (dark) with chroma 0.03–0.05; soft text: lightness
0.42 (light) / 0.85 (dark).

### Data visualization

Charts use the accent plus four categorical colours (teal, amber, rose, sky) at matched lightness,
validated for colour-vision deficiency. Never more than five series; group the rest as "Other".

## 2. Typography

**Fonts:** Geist Sans (interface and content), Geist Mono (IDs, times, numbers in tables, keys,
code). Both open-source, self-hosted through `next/font`, variable, Latin subset, `swap`.

| Token       | Size / line height | Weight   | Use                                                     |
| ----------- | ------------------ | -------- | ------------------------------------------------------- |
| `text-xs`   | 12 / 16            | 500      | Badges, captions, timestamps                            |
| `text-sm`   | 13 / 20            | 400, 500 | Dense UI: tables, sidebar, menus, buttons               |
| `text-base` | 14 / 22            | 400      | Default interface text                                  |
| `text-md`   | 16 / 26            | 400      | Chat messages, documents, reports; all inputs on mobile |
| `text-lg`   | 18 / 28            | 600      | Section titles, dialog titles                           |
| `text-xl`   | 20 / 28            | 600      | Card hero numbers                                       |
| `text-2xl`  | 24 / 32            | 600      | Page titles                                             |
| `text-3xl`  | 30 / 38            | 600      | Sign-in and onboarding headings only                    |

- Letter spacing: −0.01em at 18 px and above; 0 below.
- Numbers in tables and stats use tabular figures.
- Markdown in chat and reports: headings at `text-lg` and `text-md` semibold; paragraphs `text-md`;
  code `text-sm` mono on `--surface-2`.
- Inputs use 16 px on touch devices so the page does not zoom.

## 3. Spacing

4 px base. Tokens: `0.5`=2, `1`=4, `1.5`=6, `2`=8, `3`=12, `4`=16, `5`=20, `6`=24, `8`=32, `10`=40,
`12`=48, `16`=64.

| Context                               | Value                            |
| ------------------------------------- | -------------------------------- |
| Inside buttons and inputs, horizontal | 12 (sm 8, lg 16)                 |
| Between related controls              | 8                                |
| Card padding                          | 16 mobile, 20 desktop            |
| Between cards                         | 16                               |
| Between page sections                 | 32                               |
| Page padding                          | 16 mobile, 24 tablet, 32 desktop |

## 4. Radius

| Token         | Value   | Use                                 |
| ------------- | ------- | ----------------------------------- |
| `radius-sm`   | 6 px    | Buttons, inputs, badges, chips      |
| `radius-md`   | 8 px    | Cards, menus, popovers, list groups |
| `radius-lg`   | 12 px   | Dialogs, sheets, chat composer      |
| `radius-full` | 9999 px | Avatars, status dots, pill toggles  |

## 5. Elevation

Depth comes from borders first, shadows second.

| Level | Light                                    | Dark                                  | Use                             |
| ----- | ---------------------------------------- | ------------------------------------- | ------------------------------- |
| 0     | Border only                              | Border only                           | Cards, panels                   |
| 1     | `0 1px 2px oklch(0.2 0.01 286 / 0.06)`   | Lighter surface + border              | Raised cards on hover, composer |
| 2     | `0 4px 16px oklch(0.2 0.01 286 / 0.1)`   | `--surface-2` + border                | Menus, popovers, toasts         |
| 3     | `0 16px 48px oklch(0.2 0.01 286 / 0.18)` | `--surface-2` + border + dark overlay | Dialogs, command palette        |

No blur effects except the top bar when content scrolls under it (`backdrop-filter: blur(12px)`
with a solid fallback).

## 6. Motion

| Token         | Duration | Use                                |
| ------------- | -------- | ---------------------------------- |
| `motion-fast` | 120 ms   | Hover, press, toggles              |
| `motion-base` | 180 ms   | Menus, popovers, tabs, toasts      |
| `motion-slow` | 240 ms   | Dialogs, sheets, page-level panels |

Easing: `cubic-bezier(0.2, 0, 0, 1)` entering, `cubic-bezier(0.4, 0, 1, 1)` leaving. Leaving is
shorter than entering. Movement at most 8 px. Nothing bounces or overshoots.

Signature animations: the activity line (1.2 s loop, accent gradient sweep); streaming text appears
without animation per token; skeleton shimmer 1.5 s. With reduced motion: fades only, no shimmer,
static activity line.

## 7. Icons

Lucide, stroke 1.75. 16 px inside text-sm controls, 20 px in navigation and empty states.
Icon-only buttons always have an accessible label and a tooltip. Status icons: check-circle
(success), alert-triangle (warning), x-circle (danger), loader (running, rotating), clock (waiting),
pause-circle (paused).

## 8. Layout and breakpoints

| Name | Width          | Shell                                              |
| ---- | -------------- | -------------------------------------------------- |
| `sm` | below 640      | Bottom bar, full-width content, sheets from bottom |
| `md` | 640–1023       | Collapsed icon sidebar, content full width         |
| `lg` | 1024–1439      | Sidebar 240 px; optional right panel as overlay    |
| `xl` | 1440 and above | Sidebar 240 px; right panel 360 px docked          |

Content column widths: reading 720 px; forms 560 px; settings 800 px; tables and boards fluid.

## 9. Themes

System preference by default, with Light, Dark, System in settings and the command palette.
Theme is applied before paint (no flash). Images and charts adapt to the theme.
