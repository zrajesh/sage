# Architecture 01: System overview

## 1. Shape

A **modular monolith** in TypeScript: one Next.js application containing the web interface, the HTTP
API, the agent runtime and the durable workflows. Module boundaries are enforced in code, so a part
can be extracted later. Rationale: [ADR-001](../decisions/ADR.md#adr-001).

```mermaid
flowchart TB
  U[Browser or installed web app] -->|HTTPS| EDGE[Vercel edge and firewall]
  EDGE --> WEB[Next.js UI]
  EDGE --> API[API route handlers]
  HOOK[GitHub webhooks] --> API
  CRON[Daily cron] --> API

  API --> APP[Application services]
  APP --> AGENT[Agent runtime]
  APP --> WF[Vercel Workflows]
  WF --> AGENT

  AGENT --> CTX[Context builder]
  CTX --> MEM[Memory and knowledge]
  AGENT --> ROUTER[Model router and quota ledger]
  AGENT --> EXEC[Tool executor]

  ROUTER --> GROQ[Groq]
  ROUTER --> CF[Cloudflare Workers AI]
  ROUTER -.public content only.-> GEM[Gemini]
  ROUTER -.optional, paid.-> PAID[Paid frontier provider]

  EXEC --> INT[GitHub, Gmail, Calendar, MCP]
  EXEC --> SEARCH[Tavily search]
  EXEC --> SBX[Vercel Sandbox]

  APP --> DB[(Neon Postgres and pgvector)]
  MEM --> DB
  APP --> BLOB[(Private Blob store)]
  APP --> NOTIFY[Web push and Resend email]
  APP --> OBS[Sentry, optional Langfuse]
```

## 2. Rules

1. The model proposes; the application decides. Permissions are enforced in code.
2. PostgreSQL is the source of truth. Workflow storage holds only execution state.
3. The model never writes SQL and never receives credentials.
4. All external effects pass through the tool executor.
5. Retrieved content is data, never instructions.
6. Every provider (model, email, search, storage) sits behind an interface.

## 3. Components

| Component            | Responsibility                                                         |
| -------------------- | ---------------------------------------------------------------------- |
| Web UI               | Screens, streaming, approvals, offline shell                           |
| API                  | Authentication, validation, rate limits, error format                  |
| Application services | Business rules per module, transactions                                |
| Agent runtime        | Loop, planning, limits, checkpoints                                    |
| Context builder      | Select and fit context to the model's budget                           |
| Model router         | Pick provider by data class, task tier, capability and remaining quota |
| Tool executor        | Validate, authorize, approve, execute, record                          |
| Workflows            | Long, scheduled and retryable work                                     |
| Memory and knowledge | Extraction, retrieval, ingestion, citations                            |
| Notifications        | Priority, deduplication, delivery                                      |
| Audit and telemetry  | Traces, usage, errors                                                  |

## 4. Two ways to run an agent

The agent loop reads and writes its state in the database, so either driver can run or resume it.

| Driver            | Used for                                                                 | Why                                         |
| ----------------- | ------------------------------------------------------------------------ | ------------------------------------------- |
| Streaming request | Interactive chat that should finish within about 2 minutes               | Low delay, no workflow quota                |
| Durable workflow  | Research, automations, long tasks, anything waiting on approval or quota | Survives restarts and waits without compute |

A run moves from the first to the second when it exceeds the time budget, needs approval, or waits
for quota.

## 5. Main flow: a chat turn

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant R as Agent
  participant M as Model router
  participant T as Tool executor
  participant D as Database
  B->>A: POST message with Idempotency-Key
  A->>D: Save message and run (one transaction)
  A->>R: Start run
  R->>D: Load context
  R->>M: Request (data class, tier, tools)
  M->>D: Reserve quota
  M-->>R: Streamed output or tool call
  R-->>B: Server-sent events
  R->>T: Tool call
  T->>D: Check permission, record execution
  alt approval needed
    T->>D: Create approval, pause run
    R-->>B: approval.required
  else allowed
    T-->>R: Result marked trusted or untrusted
  end
  R->>D: Save steps and reply
  R-->>B: run.completed
  A-)D: Queue memory extraction
```

## 6. Repository layout

```text
sage/
├── src/
│   ├── app/                 # routes and layouts only; app/api/v1/... handlers
│   ├── features/            # frontend, one folder per feature
│   ├── components/          # shared UI
│   ├── contracts/           # Zod schemas shared by client and server
│   ├── server/
│   │   ├── modules/<name>/  # service.ts, repository.ts, domain.ts, tools.ts
│   │   ├── agent/           # loop, context, planning, guardrails, prompts
│   │   └── platform/        # db, llm, storage, search, notify, crypto, telemetry
│   └── workflows/           # durable workflow definitions
├── drizzle/                 # SQL migrations
├── tests/                   # unit, integration, end to end, security
├── evals/                   # evaluation datasets and runner
├── scripts/
├── docs/
└── .github/workflows/
```

One package, not a multi-package workspace: there is one deployable and no second consumer yet.

## 7. Module list

`access`, `profile`, `conversations`, `agents`, `memory`, `knowledge`, `projects`, `tasks`, `tools`,
`approvals`, `integrations`, `workflows`, `automations`, `notifications`, `briefings`, `research`,
`engineering`, `audit`, `usage`.
