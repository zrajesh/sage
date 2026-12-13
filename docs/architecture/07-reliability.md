# Architecture 07: Reliability, workflows and observability

## 1. Workflows

| Workflow                   | Trigger                                                           | Notes                                   |
| -------------------------- | ----------------------------------------------------------------- | --------------------------------------- |
| `agentRun`                 | Handoff or background request                                     | Each model call and tool call is a step |
| `memoryExtraction`         | After conversations and daily briefings (mail, calendar; ADR-107) | Batched                                 |
| `documentIngestion`        | Upload or URL                                                     | Batched embeddings                      |
| `research`                 | Request or schedule                                               | Waits for quota                         |
| `automation`               | Schedule or event                                                 | One run per occurrence                  |
| `sourceSync`               | Schedule                                                          | Mail and calendar polling               |
| `briefing`, `weeklyReview` | Schedule                                                          |                                         |
| `maintenance`              | Daily                                                             | Retention, expiry, token refresh        |
| `backup`                   | Daily                                                             | Encrypted export                        |

Rules: workflow code is deterministic; all input and output happen in steps; only IDs are passed;
every step is idempotent; permanent errors do not retry.

## 2. Scheduling on the free plan

Platform cron runs once a day with about an hour of imprecision.

- A **daily reconciler** cron creates the next day's runs. Each run sleeps until its exact time.
- Occurrences are unique per automation and time, so repeating the reconciler is harmless.
- Saving or editing an automation schedules its next occurrence immediately.
- A run stays on the deployment that started it, so recurring work is one run per occurrence rather
  than an endless loop. On waking, a run checks it is still wanted.
- If the cron is missed, the next signed-in request or webhook runs the reconciler.

## 3. Quota budgets

| Resource            | Free allowance       | Planned use and guard                                                                                                                |
| ------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Workflow events     | 50,000 a month       | A successful step uses 3. Interactive chat stays outside workflows; polling 30-minute, waking hours (about 14,000 a month, estimate) |
| Workflow data       | 1 GB written         | IDs only                                                                                                                             |
| Database compute    | 100 CU-hours a month | Database sleeps after 5 idle minutes; no frequent heartbeats; jobs grouped. Constant activity would exceed the allowance             |
| Function active CPU | 4 hours a month      | Parsing is bounded; waiting on models is not CPU work                                                                                |
| Model tokens        | Per provider         | Ledger and interactive reserve                                                                                                       |

Each shows on the monitoring screen with alerts at 70% and 90%. At 90%, non-essential background
work pauses and says so.

## 4. Failure handling

| Failure                    | Behaviour                                                                        |
| -------------------------- | -------------------------------------------------------------------------------- |
| Model timeout or error     | Retry, then next allowed route, then honest failure                              |
| Quota exhausted            | Interactive: reset time. Background: sleep and resume                            |
| Invalid tool arguments     | Structured error, one repair attempt                                             |
| External rate limit        | Honour `Retry-After`                                                             |
| Function crash or redeploy | Workflow resumes; interactive run is marked interrupted and can resume           |
| Database unavailable       | Reject dependent work with 503; start no external action that cannot be recorded |
| Duplicate webhook          | Ignored by delivery ID                                                           |
| Cancel                     | Checked before each step; in-flight calls aborted where possible                 |
| Approval expires           | No execution                                                                     |
| Extraction fails           | Conversation kept; retried                                                       |
| Integration revoked        | Tools unavailable, reconnect prompt                                              |
| Retries exhausted          | Dead-letter list in activity, with retry                                         |

**Unknown outcome:** if an external write times out, Sage records `unknown`, checks the provider for
the result, and asks the owner instead of blindly retrying. Where a provider has no idempotency key,
a marker in the payload or a pre-check prevents duplicates.

## 5. Consistency

Database changes and their follow-up work are written together: the transaction inserts an outbox row,
and a dispatcher starts the workflow. A failed start is retried by the dispatcher.

## 6. Observability

The free hosting plan keeps runtime logs for 1 hour and finished workflow data for 1 day, so history
lives in our database.

| Signal                                                       | Where                                                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Runs, steps, tool calls, approvals, tokens, latency, retries | Database, shown in Activity and Monitoring                                                       |
| Errors                                                       | Sentry free plan (5,000 a month), personal data scrubbed                                         |
| Logs                                                         | Structured, with request and run IDs                                                             |
| Traces                                                       | OpenTelemetry; optional Langfuse export with metadata only (50,000 units a month, 30-day access) |
| Uptime                                                       | One external monitor on `/health` that does not touch the database on every check                |

## 7. Backup and recovery

The free database restores only the last 6 hours, which is not enough alone.

- Daily logical export of all tables, compressed, encrypted with a separate backup key, stored in the
  private file store; keep 7 daily and 4 weekly, within quota.
- On demand: download an export, or dump the database from the owner's computer.
- A copy in the same provider does not protect against losing the account, so Sage reminds the owner
  monthly to download one.
- Restore script tested into an empty database in phase 9 and documented.
- Backup failure raises a notification.

Targets: lose at most 24 hours of data (6 hours if the database restore window suffices); restore
within 2 hours. The backup key is stored by the owner outside the hosting account.

## 8. Load and failure testing

Before release: expected load times ten on main endpoints, slow and failing dependencies, interrupted
workflows, exhausted quotas.
