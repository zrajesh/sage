# Phase 0 spike results

Written 2026-11-28 during the first unattended build run. Each result says what was verified, how,
and what is still open. Labels: **live** (run here), **mocks** (simulated), **open** (needs the owner
or deployment).

## 1. Groq free-plan limits, tool calls and structured output

**Open.** Needs a real Groq key, which the unattended build does not have and must not hold.
Until the owner provides one, the router is built and tested against the simulated model
(contract `src/server/platform/llm/types.ts`) and limits stay configuration. The owner runs the
live check once a key is set (listed under Blockers in `PROGRESS.md`). No requirement is dropped.

## 2. Cloudflare model IDs, tool support, embedding dimension, daily capacity

**Open**, same reason. The embedding contract fixes 1024 dimensions (bge-m3) and the simulator
matches it; the database vector column is created from that constant, so a different dimension
found live is a one-line change before the first migration that creates embeddings.

## 3. Workflows locally: sleep, hooks, cancel, resume

**Live.** `workflow` 5.8.0 with the in-process Vitest plugin (`pnpm test:workflows`):

- A workflow waited on a named hook, was resumed by `resumeHook`, slept for one hour without
  compute, was woken with `wakeUp`, and returned its result. Steps ran once each.
- A workflow waiting on a hook was cancelled through `getRun(runId).cancel()`; its status became
  `cancelled` and its result promise rejected.
- Not verified here: resuming after a real process restart (the in-process runner shares one
  process). The local world persists run state on disk, so this is expected to work; it is
  re-checked with the dev server in phase 4 (task 4.1) before anything depends on it.

Compatibility notes: the plugin needs the same major version as `workflow`; the transitive
`zod` copy inside the workflow CLI had a high-severity advisory, fixed with a `zod` override.
Decision: keep ADR-004 (workflows) as is.

## 4. Library and framework compatibility

**Live.** Node 22, pnpm 10, Next.js 16.4, React 19.3, TypeScript 5.9 (TypeScript 7 left out until
typescript-eslint supports it), Tailwind 4.3, Zod 4.6, Drizzle with postgres.js, Vitest 5, MSW 3
(`onUnhandledFrame` replaces `onUnhandledRequest`), Playwright 1.63 (pinned to match the
preinstalled browser; `playwright` and `playwright-core` are overridden to one version),
ESLint 9 with typescript-eslint strict type-checked rules, the vendored frontend-axiom rule
(CommonJS file loaded through `createRequire` because the package is ESM).

## 5. Cloud environment: database with pgvector, browser, network

**Live.**

- Postgres 16 runs as a system service with the `postgresql-16-pgvector` package; the vector
  extension and a vector distance query work (integration test).
- Docker has a daemon but cannot start containers, so the Docker Compose database is not usable
  there (ADR-011). The pre-push secret scan uses `docker run`, which needs the daemon started
  with `dockerd` first, then pulls the scanner image.
- Chromium is preinstalled; Playwright tests run desktop and phone-sized projects with
  `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium`.
- Outbound network goes through a proxy; npm, git clones of public repositories and Docker image
  pulls work. Provider APIs were not called.

## 6. Unattended run: resume after a usage limit, completion notice

**Partly verified.** A full run completed from a cold start: hooks installed, lock taken and
released through commits, work pushed to `main` feature by feature. Not verified: behaviour at an
actual usage limit and delivery of the completion notice (needs `Status: DONE`, so it is checked at
the end of the build).
