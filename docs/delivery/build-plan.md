# Build plan

**The build starts only when the owner says to go ahead and build.** After that it continues through
all phases without waiting.

## 1. Phases

| Phase                  | Contents                                                                                                                                            | Exit test (live)                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 0 Foundation           | Repository, ignore rules, secret scanning, CI, project skeleton, local database, progress file, unattended-run trial, **spikes**                    | Pipeline green; spikes answered                                          |
| 1 Core                 | ACC, schema and row-level security, model router and quota ledger, agent loop, tool registry, approvals, CHAT, basic MEM, traces, evaluation runner | Sign in, chat, tool call, approval, restart persistence, isolation tests |
| 2 Memory and knowledge | Full MEM, ONB, KB                                                                                                                                   | Correct, delete, cite, hostile document                                  |
| 3 Work                 | PRJ, TSK, HOME, activity                                                                                                                            | Create from chat, dependencies, grounded report                          |
| 4 Background           | WF, AUT, NTF, capture, installable app                                                                                                              | Interrupt and resume; quiet hours; time zone                             |
| 5 Integrations         | INT, GH, GML, CAL, MCP                                                                                                                              | Test accounts; revoke; hostile mail                                      |
| 6 Assistants           | RSH, ENG, BRF                                                                                                                                       | Cited report; repository review; seeded week                             |
| 7 Proactive            | PRO                                                                                                                                                 | Grounded suggestion without a prompt                                     |
| 8 Advanced             | ADV                                                                                                                                                 | Sandbox isolation; delegation limits; model comparison                   |
| 9 Hardening            | Full retest of every requirement, security review, load and failure tests, accessibility, performance, backup and restore, runbooks                 | Release checklist; final report                                          |

## 2. Phase 0 spikes

Each has a written result before the design that depends on it is fixed.

1. Real free-plan limits on the Groq account; tool calls and structured output per model.
2. Cloudflare model IDs, tool support, embedding dimension and daily capacity in tokens.
3. Workflows locally: sleep, hooks, cancel, resume after restart.
4. Library and framework version compatibility.
5. Cloud environment: database with pgvector, browser tests, network access to providers.
6. Unattended run: resume after a usage limit, completion notice.

If a spike fails, record the alternative in the decision records and continue. Stop for the owner
only if the alternative costs money, weakens security or privacy, or drops a requirement.

## 3. Task loop

For each task in the progress file:

1. Read requirement and acceptance checks.
2. Write contract and tests.
3. Implement.
4. Run lint, types, tests.
5. Run the app and verify in the browser, including the UI review checklist from the design system.
6. Review the change against the coding standards and for security; at the end of each phase run
   the frontend-axiom and backend-axiom audits and fix critical and important findings.
7. Scan for secrets, commit, push the finished feature to `main`, update progress.

A phase ends only when its exit test and all earlier phases' tests pass.

## 4. Unattended operation

| Part         | Design                                                                                                                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runner       | Cloud scheduled build run, hourly                                                                                                                                                                                   |
| State        | `PROGRESS.md` in the repository: tasks, status, evidence, blockers                                                                                                                                                  |
| Overlap      | A run claims a timestamped lock in the repository; a second run exits while the lock is fresh                                                                                                                       |
| Interruption | Small commits; the next run continues from the last pushed task                                                                                                                                                     |
| Usage limit  | Runs are rejected until the window resets; a later run resumes. Paid usage credits stay off                                                                                                                         |
| Branches     | Each completed feature is pushed to `main` as soon as its tests and live checks pass (one or more commits per feature). Unfinished work in progress is pushed to a `build` branch so nothing is lost if a run stops |
| Blocked item | Record it, continue independent work                                                                                                                                                                                |
| Connectors   | Removed from the task unless needed                                                                                                                                                                                 |
| Completion   | A workflow in the repository opens an issue mentioning the owner, so GitHub sends a notice; the task is then disabled. Tested in phase 0                                                                            |

Scheduled cloud tasks are a research preview. A run can stall on a permission prompt; the progress
file shows the last activity.

## 5. Testing

| Level         | Tool                      | Scope                                           |
| ------------- | ------------------------- | ----------------------------------------------- |
| Unit          | Vitest                    | Rules, routing, state machines, dates           |
| Integration   | Vitest with real Postgres | Services, repositories, isolation, transactions |
| External APIs | MSW and recorded fixtures | Failures and rate limits                        |
| End to end    | Playwright                | Every acceptance flow                           |
| Evaluation    | Own runner                | Agent quality                                   |
| Security      | Dedicated suite           | Authorization, injection, SSRF, approvals       |

Live provider tests use free quota, so they are few and scheduled. Anything not tested live is
reported as such.

## 6. Done

Every requirement is reported as passed live, passed with mocks only, needs deployment, or failed.
Completion is announced only when nothing is failed and the repository contains no secrets. The owner
then deploys using the [deployment checklist](../architecture/08-deployment-tools.md#8-deployment-checklist).
