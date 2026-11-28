# Architecture 05: Frontend

Visual design, components and every screen are specified in the [design system](../design/README.md),
which is binding.

## 1. Technology

Next.js App Router, React, TypeScript, Tailwind CSS 4, shadcn/ui, TanStack Query (server state),
Zustand (small UI state), React Hook Form with Zod, installable web app with a service worker.

## 2. Routes

| Route                                   | Screen                                                                |
| --------------------------------------- | --------------------------------------------------------------------- |
| `/sign-in`                              | Sign in                                                               |
| `/onboarding`                           | Guided setup and import                                               |
| `/`                                     | Home dashboard                                                        |
| `/chat`, `/chat/[id]`                   | Chat                                                                  |
| `/projects`, `/projects/[id]`           | Projects: overview, milestones, tasks, decisions, documents, activity |
| `/tasks`                                | Inbox, today, upcoming, in progress, completed                        |
| `/memory`, `/memory/review`             | Explorer and review inbox                                             |
| `/knowledge`, `/knowledge/[documentId]` | Collections, documents, reports, search                               |
| `/automations`, `/automations/[id]`     | Definitions, triggers, runs, failures                                 |
| `/integrations`                         | Accounts, tools, permissions, health                                  |
| `/activity`, `/activity/runs/[id]`      | Runs, tool calls, workflows, approvals, errors                        |
| `/monitoring`                           | Quality, latency, quota                                               |
| `/settings`                             | Profile, sessions, notifications, models, data                        |
| `/capture`                              | Quick capture and share target                                        |

Global: command palette, quick capture, approval count, notification inbox, quota indicator.
Mobile uses a bottom bar (Home, Chat, Tasks, Capture, More).

## 3. Structure

```text
src/features/chat/
├── components/
├── hooks/
├── api.ts          # queries and mutations using shared contracts
└── store.ts        # only if UI state spans components
```

No barrel files. Shared code moves to `components/` on the third use.

## 4. Rendering

Server components load initial data and render the shell. Client components handle interaction.
Pages are dynamic because they are private and use a per-request content security policy nonce. No
private response is cached publicly.

## 5. State

| State                    | Owner                                                                     |
| ------------------------ | ------------------------------------------------------------------------- |
| Server data              | TanStack Query                                                            |
| Active stream            | A reducer fed by stream events, merged into the query cache on completion |
| Filters, tabs, selection | URL                                                                       |
| Panels, drafts           | Zustand or local state                                                    |
| Forms                    | React Hook Form                                                           |

Optimistic updates only for reversible internal edits, with rollback. Approvals are never optimistic.

## 6. Data states

Every data view has loading (layout-matched skeleton), data, empty (explains the next action), error
(retry and request ID) and refreshing (old content stays). Offline and quota-waiting states are shown
where they apply.

## 7. Chat streaming

Server-sent events through a streaming request. Reconnect with the last event ID. Render Markdown
with a sanitizer: no raw HTML, no remote images, external links show their destination. Long
histories are paginated, and virtualized past about 1,000 rows. Follow output only while the reader
is at the bottom. Announce completion to screen readers without reading every token.

## 8. Approval card

Shows action, target, full input as sent, risk, why it was requested, which untrusted sources the run
read, and expiry. Approve is not the default focus. Editing the input creates a new approval.

## 9. Installable app

- Web app manifest, icons, share target to capture text and links.
- Service worker caches the static shell only, **never** private API responses.
- Push permission is requested from a user action.
- Offline capture is queued locally, sent later with an idempotency key, and cleared on sign-out.
- On iOS, push requires the app to be added to the home screen.

## 10. Performance

| Item                                          | Budget                    |
| --------------------------------------------- | ------------------------- |
| First-load JavaScript, app routes             | 170 KB compressed         |
| First-load JavaScript, graph or editor routes | 250 KB with justification |
| LCP, INP, CLS                                 | 2.5 s, 200 ms, 0.1        |

Test profile: mid-range Android, Fast 3G, 4× CPU slowdown; stress profile 6× and Slow 3G. Charts,
Markdown highlighting and editors load on demand. Bundle size is checked in CI. Field data is
collected after deployment.

## 11. Accessibility and design

WCAG 2.2 AA, keyboard access for every action, visible focus, reduced-motion support, light and dark
themes from design tokens, readable at 200% zoom. Status is never shown by colour alone.

## 12. Testing

Component tests for all data states and main interactions, network mocked with MSW. Playwright for
every acceptance flow on desktop and mobile sizes. Automated accessibility checks on each screen.
