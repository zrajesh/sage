# Architecture 02: Backend

## 1. Technology

| Concern                  | Choice                                                |
| ------------------------ | ----------------------------------------------------- |
| Runtime                  | Node.js on Vercel Functions (Fluid compute)           |
| Language                 | TypeScript, strict mode                               |
| HTTP                     | Next.js route handlers                                |
| Validation and contracts | Zod 4                                                 |
| Database access          | Drizzle ORM with SQL migrations, node-postgres driver |
| Authentication           | Better Auth                                           |
| Agent and model access   | Vercel AI SDK with our own loop                       |
| Durable execution        | Vercel Workflows                                      |
| MCP                      | Official TypeScript SDK                               |
| Logging                  | Structured JSON logger with request ID                |

Exact versions are pinned in the lockfile in phase 0, using the newest releases that the framework
and tooling support.

## 2. Layers

```text
route handler / workflow step  →  service  →  repository  →  database
                                     │
                                     └→ platform interfaces (llm, storage, notify, ...)
```

- Handlers parse, authenticate, call one service and map errors.
- Services own rules and transactions. They receive an `Actor` (user ID, origin, run ID) and check
  ownership.
- Repositories are the only code that queries tables, and only their own module's tables.
- Modules call each other through exported service functions.
- Dependency rules are lint errors.

## 3. Contracts

Schemas in `src/contracts` define every request, response and event. Handlers validate input and, in
tests, output. The client infers types from the same schemas. An OpenAPI document is generated from
them for review.

## 4. HTTP API

Base path `/api/v1`. JSON. Session cookie authentication.

| Resource                                                    | Operations                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------------- |
| `/auth/*`                                                   | Sign in, sign out, sessions, passkeys                          |
| `/profile`                                                  | Get, update profile, preferences, settings                     |
| `/conversations`                                            | List, create, get, rename, archive, delete, search             |
| `/conversations/{id}/messages`                              | List, send                                                     |
| `/conversations/starters`                                   | Suggestions for an empty chat (ADR-177)                        |
| `/attention`                                                | Badge counts and working runs for the shell (ADR-182, ADR-184) |
| `/quota`                                                    | Today's model quota for the top bar ring (ADR-183)             |
| `/runs/{id}`                                                | Get, cancel, retry                                             |
| `/runs/{id}/events`                                         | Server-sent events, resumable with `Last-Event-ID`             |
| `/memories`                                                 | List, create, update, delete, history                          |
| `/memories/candidates`                                      | List, accept, edit, reject                                     |
| `/knowledge/collections`, `/knowledge/documents`            | Create, list, upload, ingest URL, status, delete               |
| `/knowledge/search`                                         | Hybrid search                                                  |
| `/messages/assist`                                          | Summarize a shared message, draft a reply to copy              |
| `/projects`, `.../milestones`, `.../decisions`, `.../risks` | Manage, report                                                 |
| `/tasks`, `.../comments`, `.../dependencies`                | Manage, views                                                  |
| `/tools`                                                    | List, change permission                                        |
| `/approvals`                                                | List, approve, reject                                          |
| `/integrations`, `/integrations/mcp/servers`                | Connect, callback, health, disconnect; MCP review              |
| `/workflows`                                                | List, get, cancel, retry                                       |
| `/automations`                                              | Manage, test, activate, pause, runs                            |
| `/notifications`                                            | List, read, dismiss, mute, push subscription                   |
| `/briefings`                                                | List, get, generate                                            |
| `/suggestions`, `/suggestions/{id}`                         | List ranked (open or muted); accept, dismiss, mute             |
| `/research`                                                 | Start, list, get report                                        |
| `/engineering`                                              | Answer one task about a chosen repository                      |
| `/activity`                                                 | Unified timeline                                               |
| `/usage`                                                    | Quota and spend by provider                                    |
| `/data`                                                     | Export, delete                                                 |
| `/webhooks/github`                                          | Signed events                                                  |
| `/cron/daily`                                               | Reconciler, protected by cron secret                           |
| `/health`                                                   | Liveness and dependency status                                 |

## 5. Conventions

**Errors**

```json
{
  "error": {
    "code": "approval_expired",
    "message": "Safe to show",
    "requestId": "…",
    "details": {}
  }
}
```

| Status        | Meaning                                  |
| ------------- | ---------------------------------------- |
| 400           | Invalid input                            |
| 401, 403      | Not signed in, not allowed               |
| 404           | Missing or owned by someone else         |
| 409           | Version or idempotency conflict          |
| 429           | Rate or quota limit, with `Retry-After`  |
| 502, 503, 504 | Dependency failure, unavailable, timeout |

**Pagination:** cursor based (`?cursor=&limit=`, default 25, maximum 100). No unbounded lists.

**Idempotency:** writes that create records or cause external effects require `Idempotency-Key`. The
key, request hash and response are stored for 24 hours. Same key with different content returns 409.

**Concurrency:** mutable records carry `version`; updates send it and conflict returns 409.

**Timeouts:** database statement 5 s; external API 2 s in a user request, longer only inside workflow
steps; model calls 60 s with cancellation.

**Retries:** three attempts, exponential backoff with jitter, honouring `Retry-After`. Only for
idempotent operations.

## 6. Stream events

`run.started`, `message.delta`, `tool.started`, `tool.completed`, `tool.failed`, `plan.updated`,
`approval.required`, `quota.waiting`, `run.handoff`, `run.completed`, `run.failed`, `run.cancelled`.

Each has an increasing ID. Events are persisted at step boundaries, so a reconnecting client replays
completed steps and then follows live ones. Partial text between boundaries may be re-sent whole.

## 7. Tool definition

```ts
export const createTask = defineTool({
  id: "tasks.create",
  description: "Create a task for the owner",
  input: CreateTaskInput,
  output: TaskOutput,
  permission: "tasks:write",
  risk: "internal_write",
  timeoutMs: 5_000,
  retry: { attempts: 1 },
  idempotency: "required",
  audit: "outcome",
  outputTrust: "trusted",
  egress: false,
  execute: (input, ctx) => tasksService.create(ctx.actor, input, ctx.idempotencyKey),
});
```

Registering a definition is the only step needed to add a tool.

## 8. Dependencies

- Added only with a stated reason; lockfile committed; install scripts reviewed.
- Automated update pull requests and vulnerability scanning in CI.
