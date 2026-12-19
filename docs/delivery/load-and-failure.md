# Load and failure-injection results (task 9.4)

Architecture 07 section 8 asks for expected load times ten on the main endpoints, slow and failing
dependencies, interrupted workflows and exhausted quotas before release. PRD 04 sets warm API
latency, excluding models, at p99 300 ms or less.

## Load test

`pnpm load-test <base URL>` (`scripts/load-test.ts`) runs against a production build started with
test sign-in on (the second end-to-end server, port 3201). Expected peak use is about 2 requests a
second (one owner, a screen loading a few lists at once), so each read endpoint is driven at 20 a
second from 4 paced clients for 10 seconds, then all eight at once at 20 a second in total, then
chat sends at 1 a second on one conversation (one reply at a time, ADR-016). The script exits 1 if
any request fails or a read p99 is above 300 ms.

Worst of two runs on 2026-12-19 (cloud build machine, local Postgres 16 with pgvector, simulated model; label
**mocks** for the model, **live** for the server and database):

| Run                                | Calls    | Failed | Worst p95 | Worst p99 |
| ---------------------------------- | -------- | ------ | --------- | --------- |
| Each read endpoint alone at 20/s   | 200 each | 0      | 10 ms     | 14 ms     |
| All 8 read endpoints at once, 20/s | 25 each  | 0      | 36 ms     | 55 ms     |
| Chat send, 1/s (simulated model)   | 10       | 0      | 288 ms    | 288 ms    |

Endpoints: health, conversations, memories, activity, tasks, approvals, notifications, projects.
Numbers on the free hosting plan (cold starts, a remote database that sleeps after 5 idle minutes)
can only be measured after deployment (label **deploy**); the same script runs against it.

## Failure injection

| Failure                                      | Where it is tested                                                                                     | Result                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Database refuses connections                 | `tests/integration/failure-injection.test.ts` (real driver, closed port); live server on a closed port | 503 `unavailable`, `Retry-After: 5`, no details; pages go to the Error page (ADR-144) |
| Connection killed inside a transaction       | `failure-injection.test.ts` (`pg_terminate_backend` mid-write)                                         | 503; the write made before the kill is gone                                           |
| Multi-step write fails at its last step      | `failure-injection.test.ts` (trigger fails the supersession's final update)                            | Old memory kept, new one not stored                                                   |
| Deadlock, serialization failure, vanished FK | `src/server/platform/http/http.test.ts`                                                                | 503 retryable or 409                                                                  |
| Model timeout, error, rate limit, truncation | Router and loop unit tests (task 1.6, 1.9), recorded evals                                             | Next allowed route, then an honest failure                                            |
| Exhausted quota                              | Router and ledger tests, `agent-run-rate-limit.test.ts`, `activity-quota-wait.spec.ts`                 | Interactive: reset time; background: waits and resumes                                |
| Interrupted workflows and runs               | `agent-run-interruption.test.ts`, `agent-run-abandoned.test.ts`, workflow tests                        | Resumed or marked interrupted with a retry; nothing lost silently                     |
| External rate limits and `Retry-After`       | `provider-rate-limit.test.ts`, integration provider-call tests                                         | Honoured                                                                              |
| Duplicate and replayed webhooks              | `github-webhook-replay.test.ts`                                                                        | Ignored by delivery ID and body hash                                                  |
| Retries exhausted                            | `activity-dead-letters.spec.ts`                                                                        | Dead-letter list with retry                                                           |

Open, for after deployment: a function crash or redeploy in the middle of a hosted workflow, and
real provider slowness (simulators only until keys exist, see Blockers).
