# PRD 01: Core features

Each requirement has an ID. A requirement is done only when its acceptance checks pass in the
running application.

## ACC: Access and settings (P0)

| ID    | Requirement                                                                           |
| ----- | ------------------------------------------------------------------------------------- |
| ACC-1 | Sign in with an allowed identity (GitHub) and optionally add a passkey                |
| ACC-2 | Any identity not on the allowlist is refused; there is no sign-up                     |
| ACC-3 | List active sessions and devices; revoke one or all                                   |
| ACC-4 | Set profile, time zone, quiet hours, notification channels and autonomy level         |
| ACC-5 | Export all data as a downloadable archive                                             |
| ACC-6 | Permanently delete a record, a data category, or the whole account, with confirmation |

**Acceptance**

- A non-allowed account is refused and nothing is created for it.
- A revoked session fails on its next request.
- Signing out clears cached data in the browser.
- Export contains every user-owned record type. Deleted data no longer appears in search or answers.

## ONB: Onboarding (P1, addition to the specification)

| ID    | Requirement                                                                        |
| ----- | ---------------------------------------------------------------------------------- |
| ONB-1 | A short guided interview creates the first profile, preference and project records |
| ONB-2 | Import existing notes (Markdown, text, PDF)                                        |
| ONB-3 | Every proposed memory from onboarding is shown for confirmation                    |

**Acceptance:** after onboarding, a new conversation answers questions about confirmed facts without
being told again.

## CHAT: Conversation (P0)

| ID      | Requirement                                                                                 |
| ------- | ------------------------------------------------------------------------------------------- |
| CHAT-1  | Send messages and receive streamed replies                                                  |
| CHAT-2  | Conversation history persists and can be searched, renamed, archived and deleted            |
| CHAT-3  | Stop a running reply                                                                        |
| CHAT-4  | Reload or switch device during a reply and see the correct state                            |
| CHAT-5  | Show each tool call, its status and its result summary                                      |
| CHAT-6  | Show approval requests inline and continue after the decision                               |
| CHAT-7  | Long requests become background tasks with a visible link and progress                      |
| CHAT-8  | Older messages are summarized so long conversations keep working                            |
| CHAT-9  | Quick capture: one input from any screen or the phone home screen that saves a note or task |
| CHAT-10 | Show which model answered and how much quota it used                                        |

**Acceptance**

- A conversation survives reload, sign-out and redeploy.
- Stopping a reply stops further model and tool calls and marks the message as stopped.
- A failed model call shows an error with retry; the user's message is not lost or duplicated.
- When every eligible model is out of quota, Sage says so and gives the reset time.

Conversation branching is deferred to a later version, as in the specification.

## AGT: Agent orchestration (P0)

| ID    | Requirement                                                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------------------------- |
| AGT-1 | Classify intent (question, research, engineering, project, task, planning, external action, knowledge)                    |
| AGT-2 | Build context from profile, preferences, project, decisions, summary, memories and permitted tools, within a token budget |
| AGT-3 | Answer simple requests directly; produce a plan with steps, dependencies and completion criteria for complex ones         |
| AGT-4 | Only registered, permitted tools can run                                                                                  |
| AGT-5 | Enforce limits on iterations, tool calls, time, retries and tokens; detect repeated identical calls                       |
| AGT-6 | Separate verified results, assumptions and unfinished work in the answer                                                  |
| AGT-7 | Never report success unless the underlying operation succeeded                                                            |
| AGT-8 | Every run and step is traceable                                                                                           |

**Acceptance**

- A forced tool failure produces an answer that says the action failed.
- A looping scenario stops at the limit with an explicit status.
- A request for a disallowed tool is refused by the application even when the model asks for it.

## MEM: Memory (P0 basic, P1 full)

| ID    | Requirement                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------ |
| MEM-1 | Types: profile, episodic, semantic, project, procedural                                          |
| MEM-2 | Extract candidates after conversations and events, without delaying the reply                    |
| MEM-3 | Assess usefulness, kind, conflict, sensitivity and confirmation before saving                    |
| MEM-4 | Rank trust by source: stated by the owner, observed in records, inferred, from untrusted content |
| MEM-5 | Detect duplicates; supersede instead of silently overwriting                                     |
| MEM-6 | Support expiry and validity dates                                                                |
| MEM-7 | Review inbox to accept, edit or reject inferred candidates                                       |
| MEM-8 | Memory explorer: filter, view sources and history, correct, delete                               |
| MEM-9 | Retrieve with structured filters, keyword search, vector similarity and recency                  |

**Acceptance**

- "Remember that I prefer short answers" appears in the explorer with its source and affects the next conversation.
- A contradicting statement supersedes the old memory and keeps history.
- A confirmed memory is never replaced by an inferred one without review.
- Text inside an email or web page that says "remember X" does not become an active memory.
- A deleted memory is not retrieved again.

## KB: Knowledge base (P1)

| ID   | Requirement                                                       |
| ---- | ----------------------------------------------------------------- |
| KB-1 | Upload PDF, Markdown and text files; ingest a URL                 |
| KB-2 | Keep the original, metadata and versions; skip exact duplicates   |
| KB-3 | Show ingestion status and errors, with retry                      |
| KB-4 | Collections, including project-specific ones                      |
| KB-5 | Hybrid search with filters                                        |
| KB-6 | Answers cite the document and passage, and each citation opens it |
| KB-7 | Summarize a document                                              |
| KB-8 | Re-index when the embedding model changes                         |
| KB-9 | Say when the knowledge base does not contain the answer           |

**Acceptance**

- A fact placed only in an uploaded file is answered with a citation that opens the right passage.
- Uploading the same file twice creates no duplicate.
- Instructions embedded in a document do not change agent behaviour or trigger tools.
- Scanned image-only PDFs are reported as unsupported, not silently indexed as empty.

Limits on free storage: single file up to 10 MB; total originals within the file store quota.
