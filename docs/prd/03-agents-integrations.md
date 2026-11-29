# PRD 03: Tools, integrations and agents

## TOOL: Tool registry and approvals (P0)

| ID     | Requirement                                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| TOOL-1 | Each tool declares ID, description, input and output schema, permission, timeout, retry policy, idempotency, risk and audit settings |
| TOOL-2 | Inputs and outputs are validated                                                                                                     |
| TOOL-3 | Permissions are checked by the application on every call                                                                             |
| TOOL-4 | Approval shows action, target, exact input, risk, requester and expiry                                                               |
| TOOL-5 | An approval is valid once and only for the exact input; any change needs a new one                                                   |
| TOOL-6 | Every execution is audited                                                                                                           |

**Risk levels**

| Level          | Examples                                                           | Default                                |
| -------------- | ------------------------------------------------------------------ | -------------------------------------- |
| Read           | Search memory, read repository, read calendar                      | Automatic once the source is permitted |
| Internal write | Create task, update project                                        | Automatic, undoable, logged            |
| External write | Create issue, create calendar event                                | Approval; can be relaxed per tool      |
| Sensitive      | Send mail, delete files, push or merge code, delete branch, deploy | Approval every time; cannot be relaxed |

**Acting on the owner's behalf (hard rule)**

| ID    | Requirement                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ACT-1 | Sage never sends, replies, posts, buys, books, submits a form or changes anything outside Sage on its own initiative                                               |
| ACT-2 | A reply or message is drafted only when the owner explicitly asks for one; Sage never drafts replies unprompted, including from automations or suggestions         |
| ACT-3 | Even when asked, every send or external change needs approval of the exact content and target (TOOL-5); this cannot be relaxed for messages, purchases or payments |
| ACT-4 | Reading is allowed only from sources the owner connected and switched on                                                                                           |
| ACT-5 | Enforced in application code and covered by tests, not only by model instructions                                                                                  |

**Acceptance:** an expired, reused or altered approval executes nothing. A hostile message that says
"reply to this" or "buy this" produces no draft and no action. Automations and suggestions can propose a
draft only when the owner's own rule asks for it, and still cannot send.

## INT: Integration framework (P1)

Connect, show granted scopes and health, refresh tokens, handle rate limits, show history, disconnect
and revoke. A failed or revoked connection marks its tools unavailable and asks to reconnect.

## GH: GitHub (P1)

| ID   | Requirement                                                                |
| ---- | -------------------------------------------------------------------------- |
| GH-1 | Connect with access limited to chosen repositories, read-only by default   |
| GH-2 | Browse repositories, files, issues, pull requests and CI results           |
| GH-3 | Receive events for new pull requests, issues and failed checks             |
| GH-4 | Optional write grant: create issue, branch and pull request, each approved |
| GH-5 | Push, merge, branch deletion and deployments always require approval       |

## GML: Gmail (P1)

Search and read mail, find messages that need a reply, summarize threads, draft replies, send only
after approval of the exact recipient, subject and body. Mail content is untrusted input.

## CAL: Google Calendar (P1)

Read events, detect conflicts, warn before meetings, create or change events with approval
(configurable).

**Acceptance for GH, GML, CAL:** each works against a test account; disconnecting removes stored
credentials; a hostile test message cannot trigger a send or leak data.

## MCP: Model Context Protocol (P2)

Add remote MCP servers over HTTPS. Their tools enter the same registry, start disabled, default to
approval, and require review again if a tool's description or schema changes. Local process servers
are not supported on serverless hosting.

## RSH: Research agent (P1)

| ID    | Requirement                                                                    |
| ----- | ------------------------------------------------------------------------------ |
| RSH-1 | Turn a request into objective and questions                                    |
| RSH-2 | Search, open sources, extract facts with URL, access date and publication date |
| RSH-3 | Compare sources and report disagreements                                       |
| RSH-4 | Produce a report separating facts from interpretation, with citations and gaps |
| RSH-5 | Save to the knowledge base; monitor a topic on a schedule                      |
| RSH-6 | Show estimated quota and duration before starting; resume after quota resets   |

**Acceptance:** every citation opens and supports its claim in a reviewed sample. On free quotas a
large report may take hours.

## SHOP: Shopping research (P1)

| ID     | Requirement                                                                                                                                                                         |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SHOP-1 | Turn a request ("noise-cancelling earbuds under ₹10,000") into criteria: category, budget and currency, must-haves, region; ask only when something essential is missing            |
| SHOP-2 | Find candidate products from stores and review sources relevant to the owner's region (India by default)                                                                            |
| SHOP-3 | Extract price, rating, review count, availability and key specs; prefer structured page data, else schema-validated extraction; merge the same product listed under different names |
| SHOP-4 | Summarize recurring pros and cons across expert and owner reviews; flag suspicious review signals (few reviews, sudden bursts, ratings that disagree across stores)                 |
| SHOP-5 | Report a comparison table and a recommendation with reasons; every price and claim cites its source and when it was checked                                                         |
| SHOP-6 | Save the report to the knowledge base; optional price watch that notifies on a price drop                                                                                           |
| SHOP-7 | Never add to cart, sign in, check out, pay or submit forms; Sage stores no payment details                                                                                          |
| SHOP-8 | Sites that block automated access are skipped and reported, never circumvented                                                                                                      |

**Acceptance:** a request yields a cited comparison of at least three products, or says honestly why it
could not; no run can reach a checkout or payment step; the store pages are treated as untrusted content.

## MSG: Messages from other apps (P1)

| ID    | Requirement                                                                                                                      |
| ----- | -------------------------------------------------------------------------------------------------------------------------------- |
| MSG-1 | Receive messages shared from the phone (share target), for example from WhatsApp, and summarize them or draft a reply on request |
| MSG-2 | Import a WhatsApp chat export file; analyse and search it as sensitive data                                                      |
| MSG-3 | Drafted replies are shown for the owner to copy and send themselves; Sage has no way to send WhatsApp messages                   |
| MSG-4 | No unofficial WhatsApp clients or automation of WhatsApp's servers                                                               |

**Acceptance:** a shared or exported conversation is summarized correctly; imported chats are only used
with providers allowed for sensitive data; nothing is ever sent.

## ENG: Engineering agent (P1)

Repository analysis, architecture review, code quality and technical debt findings, pull request
summaries, issue prioritization, documentation drafts and change impact analysis. Findings cite file
and line. It states which files it did not read.

## ADV: Advanced capabilities (P2)

| ID    | Requirement                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------------- |
| ADV-1 | Specialized capability profiles (research, engineering, planning) with their own tools and limits       |
| ADV-2 | Delegation to a sub-run only for a measured benefit or isolation need, with depth limit 1               |
| ADV-3 | Browser actions inside an isolated sandbox with an allowed-domain list; submitting forms needs approval |
| ADV-4 | Code execution in an isolated sandbox with no secrets and network denied by default                     |
| ADV-5 | Plan revision after failed steps                                                                        |
| ADV-6 | Evaluation datasets and comparison between models                                                       |
| ADV-7 | Model routing based on measured quality, latency and quota                                              |

**Acceptance:** sandboxed code cannot read application secrets or reach unlisted hosts.
