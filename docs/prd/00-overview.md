# PRD 00: Overview

## 1. Problem

General chat assistants forget context, cannot act safely across personal tools, and never raise a
problem on their own. The owner repeats the same background in every session and tracks projects,
mail, calendar and code by hand.

## 2. Product

Sage is a persistent personal AI system. It combines a chief of staff, research assistant, project
manager, engineering assistant, knowledge base and automation engine in one private web app that
installs on a phone.

## 3. Users

| Stage     | Users                | Consequence                                        |
| --------- | -------------------- | -------------------------------------------------- |
| Release 1 | One owner, daily use | Sign-up disabled, one allowed account              |
| Later     | Other people         | Data is isolated per user from the first migration |

## 4. Goals

1. The owner never has to re-explain stable context.
2. Requests end in completed, verified work, not only advice.
3. Sage raises overdue, stale or failing items without being asked.
4. Nothing sensitive happens without the owner's approval.
5. Everything the agent did can be traced afterwards.
6. Running cost is zero while usage stays within free limits.

## 5. Non-goals for release 1

- Billing, teams, sharing or public sign-up.
- Native mobile apps. The installable web app covers phones.
- Voice input and output.
- Autonomous spending, deployments to production, or unrestricted computer control.
- A self-improving agent that changes its own prompts or permissions.
- Controlling or reading apps on the owner's computer or phone. A Mac helper app for this is planned
  for release 2 (ADR-014).
- Automating WhatsApp or any messaging service the owner has not connected through an official API.

## 6. Core principles

Context-aware, action-oriented, persistent, proactive, reliable, controlled autonomy, extensible,
observable.

## 7. Constraints

| Constraint                            | Effect on the product                                                                                                             |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Free tiers only                       | Daily and monthly quotas are product behaviour: Sage shows usage, queues work when a quota is spent, and says when it will resume |
| Free open models by default           | Long reasoning and research are slower and weaker than with paid frontier models. Quality is measured, not assumed                |
| Serverless hosting                    | No always-on process; long work runs as durable workflows                                                                         |
| Public source repository              | No secrets or personal data in code, tests, logs or documents                                                                     |
| Personal, non-commercial hosting plan | A commercial release requires a paid plan                                                                                         |

## 8. Success measures

Measured by Sage itself from its own records.

| Measure                                                  | Target for release 1                                         |
| -------------------------------------------------------- | ------------------------------------------------------------ |
| Accepted tasks that end in an explicit final state       | 100% (no silent loss)                                        |
| Sensitive actions executed without valid approval        | 0                                                            |
| Regression evaluation pass rate                          | At least 85% overall; 100% for permission and approval cases |
| Task creation from natural language correct on first try | At least 90% on the evaluation set                           |
| Relevant memory present in retrieved context             | At least 90% on the evaluation set                           |
| Research claims with a working citation                  | At least 95%                                                 |
| Scheduled briefing delivered within one hour of its time | At least 95% over 14 days                                    |
| Monthly service cost                                     | 0                                                            |

Quality targets are provisional. If free models cannot reach one, the report states the measured
number and the options. The target is not lowered silently.

## 9. Priority

Everything listed in this PRD ships in release 1. Priority only orders the build:

- **P0**: foundation others depend on.
- **P1**: main daily value.
- **P2**: advanced capability.

## 10. Risks

| Risk                                 | Impact                             | Response                                                                        |
| ------------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------- |
| Free quotas shrink or end            | Features slow or stop              | Provider-neutral model layer; quota screen; paid providers can be switched on   |
| Free models too weak for planning    | Wrong or shallow results           | Smaller steps, schema validation, evaluation gate, honest status                |
| Prompt injection through mail or web | Data leak or unwanted action       | Controls outside the model ([security](../architecture/06-security.md))         |
| Google access to Gmail restricted    | Weekly reconnect or blocked access | Reconnect flow; verification needed before release to others                    |
| Scope size                           | Long build, partial features       | Phases with live acceptance tests; no phase starts while the previous one fails |
