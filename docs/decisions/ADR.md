# Architecture decision records

All decisions below were approved by the owner on 2026-11-29.

<a id="adr-001"></a>

## ADR-001: One TypeScript application (Accepted 2026-11-29)

**Context.** The specification chose Python and FastAPI. Hosting is Vercel. There, running Next.js
and FastAPI in one project uses Services, which is in beta, and the Python workflow library is also
in beta. The TypeScript workflow library is generally available.

**Decision.** Next.js and TypeScript for interface, API, agent and workflows.

**Why.** Removes two beta dependencies; shares contracts without generation; one deployment; a mature
multi-provider model library, which free-tier routing needs. It follows the specification's own aim
of avoiding cross-language communication.

**Cost.** Departs from the specification. Less of Python's AI tooling.

**Rejected.** FastAPI on Vercel Services (viable if Python matters to the owner; accept both betas,
and rewrite the backend document). A separate Python host (a second platform, and free hosts for
always-on processes bring their own limits).

<a id="adr-002"></a>

## ADR-002: Free-first, multi-provider models with data classes (Accepted 2026-11-29)

**Decision.** Groq and Cloudflare by default; Gemini only for public content, off by default; a paid frontier
provider as an optional profile.

**Why.** Zero cost is required. Providers are admitted by what they do with data, not only price.

**Cost.** Weaker reasoning than frontier paid models, tight token limits, slower research.

**Rejected.** Gemini free tier for personal data (used for product improvement, human review).
Voyage embeddings (training opt-out needs a payment method). Locally hosted models (the deployed app
cannot reach them while the computer is off).

## ADR-003: Our own agent loop on the AI SDK (Accepted 2026-11-29)

Replaces the OpenAI Agents SDK. The application must own state, permissions, approvals, checkpoints
and provider choice, and models must be replaceable. A managed agent service would hold the loop
outside the application. Cost: we maintain the loop and test it ourselves.

## ADR-004: Vercel Workflows instead of Temporal (Accepted 2026-11-29)

Temporal needs a server and long-running workers, which the hosting does not provide. Cost: event
quota and platform coupling. Workflow definitions stay thin and call services, so the engine can be
replaced.

## ADR-005: PostgreSQL only, no Redis (Accepted 2026-11-29)

Rate limits, idempotency, quota ledger and outbox live in Postgres. Add Redis when measurements show
a need. Cost: more database load on a limited free compute allowance.

## ADR-006: One owner now, multi-user-ready data (Accepted 2026-11-29)

Allowlisted sign-in, `user_id` and row-level security from the first migration. Adding isolation later
is far riskier than carrying it now.

## ADR-007: Traces in our database; external tools optional (Accepted 2026-11-29)

Platform logs expire quickly, and self-hosting a trace platform is impractical here. Langfuse export,
if enabled, carries no content.

## ADR-008: Nonce content security policy with dynamic rendering (Accepted 2026-11-29)

Private pages are dynamic anyway. A strict policy on prerendered pages blocks the framework's inline
scripts. New policies start in report-only mode.

## ADR-009: Poll Google, receive GitHub webhooks (Accepted 2026-11-29)

Google push needs extra cloud messaging setup and renewals. Polling every 30 minutes is enough for
release 1 and fits free limits.

## ADR-010: Trust tiers instead of confidence scores (Accepted 2026-11-29)

Memory ranks by where a fact came from. A model's own confidence number is not reliable.

## ADR-011: Local Postgres service for tests when containers are unavailable (Accepted 2026-11-28)

Context: the cloud build environment runs a Docker daemon but cannot start containers.
Decision: tests read `TEST_DATABASE_URL` and work against any Postgres 16 or newer with pgvector.
Docker Compose remains the documented local setup; the cloud build uses the system Postgres service
with the `postgresql-16-pgvector` package and a passwordless local role.
Consequence: no change to test code; only the way the database is provided differs.

## ADR-012: Chat replies are generated whole, then streamed in chunks (Accepted 2026-11-29)

Context: the model router returns a finished result (it owns quota reservation, fallback and
settlement), not a stream.
Decision: the chat endpoint asks the router for the reply, then sends it as server-sent events in small
chunks. Stop cancels the stream and keeps the partial text; a failure keeps the owner's message and
offers Retry, which answers again without storing the message twice.
Consequence: first text appears after the model finishes. Token-level streaming through the router is
a later change behind the same event format, so the interface does not change.

## ADR-013: Non-superuser database role for tests (Accepted 2026-11-29)

Row-level security does not apply to superusers. The test role must not be a superuser, and the
extension is created once by an administrator. Tests that check isolation fail loudly otherwise.

## ADR-014: Mac helper deferred to release 2 (Accepted 2026-11-29)

**Context.** The owner wants Sage to open and read apps on their computer, including WhatsApp Desktop.
A cloud web app cannot reach the owner's devices; this needs a native helper app on the Mac.

**Decision.** Not in release 1. Planned for release 2 as a signed Swift menu-bar app: outbound-only
paired connection, fixed command list, per-app allowlist set on the Mac, read through the macOS
accessibility interface, two-key approval (Sage and a local dialog) for any typing or clicking, and a
"paste the draft, the owner presses Send" rule for messages.

**Why.** It is a second app that cannot be tested in the cloud build, it adds weeks on a limited usage
plan, and it is the largest security step in the product. The approval, taint and permission systems
it depends on are built in release 1, so adding it later is clean.

**Rejected.** Unofficial WhatsApp clients that emulate WhatsApp Web: against WhatsApp's terms, risk a
ban of the owner's number, and would put private chats on a cloud service.

## ADR-016: One reply at a time per conversation, held in the server process (Accepted 2026-11-29)

**Context.** Two tabs sending in the same conversation could interleave messages and replies.

**Decision.** The send endpoint refuses a second reply for a conversation while one is being written
(409 `reply_in_progress`). The guard is an in-memory set released when the stream ends or is stopped.

**Why.** Sage runs as one server process for one owner. A database lock would have to be held for the
whole stream, which costs a connection per reply.

**Consequence.** If the app is ever run as several instances, replace the set with a row in the run
table. A crashed process loses the set, which is the correct reset.

## ADR-017: Onboarding projects are stored as project memories until project records exist (Accepted 2026-11-29)

**Context.** Onboarding step 3 collects projects, but project records arrive with task 3.1.

**Decision.** Each project row becomes a proposed `project` memory, confirmed by the owner in step 5
like every other proposal. Task 3.1 converts confirmed project memories into project records.

**Why.** It keeps ONB-1 and ONB-3 working now without a second storage path. Imported notes are treated
as outside content: the model only proposes, and nothing is saved before the owner confirms.

**Consequence.** PDF text is read with `unpdf` on the server (also used by knowledge ingestion in 2.6).

**Update (2026-11-30, task 3.1).** A confirmed interview project now also becomes a project record
(Active as active, Paused and Idea as paused), and its memory links to it through `project_id`. The
record takes the name typed in step 3, even if the owner reworded the memory in review. An existing
project with that name is reused, never changed. Proposals from imported notes carry no project, so
outside content cannot create one. Memories and collections link to projects through (project,
owner) keys that clear only `project_id` when the project is deleted (migration 0017).

## ADR-018: Knowledge ingestion runs inside the request until background workflows exist (Accepted 2026-11-29)

**Context.** KB-1 to KB-3 need extraction, storage, chunking and indexing. Background workflows (4.1)
and the hosted file store are not built yet.

**Decision.** Upload and URL ingestion run synchronously in the request, in two steps: the document,
its version and its chunks are saved in one transaction, then indexing runs; an indexing failure
leaves a visible `failed` document with Retry instead of losing the upload. Originals go to a
`FileStore` behind `src/server/platform/files`; until the hosted private store is configured, a
simulated store keeps them on local disk (`FILE_STORE_DIR`, default `.data/files`, git-ignored),
under random keys that are pattern-checked before any path is built. Pages are fetched by the guarded
fetcher in `src/server/platform/net`; in development and tests it runs against a simulated web
(synthetic hosts behind the same SSRF checks) unless `ENABLE_WEB_FETCH=true`. Unsupported files are
recorded with their reason but their bytes are not kept. Exact duplicates are found by SHA-256 per
owner (unique index), which also settles concurrent uploads of the same file.

**Why.** It meets the acceptance criteria now with the smallest moving parts, and the two seams (file
store, fetcher) are the ones the hosted versions plug into.

**Consequence.** Task 4.1 moves ingestion into a workflow (status `queued` is already modelled). Large
PDFs make the upload request slower until then; the 10 MB, 500-page and 20-second parse limits bound it.
Production refuses to start the file store until the hosted adapter exists.

## ADR-019: Knowledge search, document view, originals and summaries (Accepted 2026-11-29)

**Context.** Task 2.7 needs search (KB-5), passages that open at the right place (KB-6), summaries
(KB-7) and re-indexing (KB-8). Some details were open: when a search runs, how a stored original is
served safely, where per-document actions live before the shared Menu component exists, and whether
summaries are stored.

**Decision.** Search runs when the owner presses Enter, not on every keystroke, because every search
embeds the query and counts against the free embedding quota; it is rate limited per owner. It
searches only the current version of ready documents, fuses keyword and vector ranks like memory
retrieval, and falls back to keywords when embeddings fail. The document view shows each passage with
its own anchor (`#passage-<chunk id>`), removes the overlap chunking adds between neighbours, and
tracks the fragment itself, because client-side navigation does not update `:target`. Originals are
downloaded through an owner-checked route as attachments; only PDFs keep their type, everything else
is sent as `text/plain`, so a stored web page can never run in the app's origin. Summarize, Details,
Re-index, Download original and Delete are visible buttons until the Menu component (task 1.4) exists;
then Re-index, Move and Delete move into the menu. Summaries are generated on request with the light
model tier, no tools, and the document text delimited and escaped; they are not stored yet. Re-index
drops all of the document's vectors and rebuilds them; `POST /knowledge/reindex` rebuilds documents
whose vectors come from an older embedding model, and becomes a scheduled job with task 4.1.

**Why.** Each choice is the simplest one that meets the requirement without spending quota or
weakening the security rules, and each is easy to change later.

**Consequence.** Repeated Summarize calls cost a model call each; storing summaries per version is a
small follow-up if usage shows it matters.

## ADR-020: Chat answers cite knowledge passages by verified labels (Accepted 2026-11-29)

**Context.** KB-6 requires answers that cite the document and passage, with each citation opening it.
Architecture 04 section 8 sets the shape (supply passages, verify cited IDs, render links) but left open
when chat searches the knowledge base, how passages are labelled, where citations are stored and where
a citation opens before the right panel exists.

**Decision.** Every owner message whose topic words (filler words removed) match the knowledge base gets
up to four passages from the current version of ready documents, in their own transaction so a failed
search never touches the stored message. Passages go into the system prompt as escaped, delimited data
with short labels (`S1`…`S4`), never chunk IDs, so the model cannot cite a passage it was not given.
Before anything is streamed or saved, labels that were supplied become numbers in order of first use
(`[1]`), invented labels are removed, and the verified citations (number, chunk, document, title, page)
are stored as `jsonb` on the reply (migration 0010). A stopped reply keeps only the citations still in
its text. The reply shows `[n]` as a superscript link to its source chip under the message, and the chip
opens the document at the passage (`/knowledge/<id>#passage-<chunk>`); it moves to the right panel when
that exists. The simulated model quotes and cites the first supplied passage so the flow can be checked
without a real model.

**Why.** Short labels keep prompts small and make verification a simple lookup; storing the verified
citations with the message keeps history stable even if the search would rank differently later.

**Consequence.** A citation points at a chunk of the version it was made from; after a document gets a
new version or is deleted, the chip opens the document without a marked passage (or its not-found
state). Searching on every message costs one embedding call per message; the filler filter skips small
talk.

**Addendum (same day): "Ask about this".** A conversation can be scoped to one document
(`conversations.document_id`, migration 0011, cleared when the document is deleted). Its answers search
only that document; the chat shows "Answers only from" with the document's chip. The create endpoint
checks the document under the owner's row-level security first, because the foreign key alone would
accept another owner's document id. Other modules reach the knowledge module only through its new
`service.ts`.

## ADR-021: Untrusted passages travel as a data message; only delimiter tags are neutralized (Accepted 2026-11-29)

**Context.** The hostile-content suite (task 2.8) showed two gaps. Chat put document passages inside the
system prompt, against security rule 4 ("never in system instructions"). And escaping every `<` (and
turning `"` into `'`) in untrusted text leaked into replies: a model quoting a passage showed the owner
`&lt;img …` instead of the words in the document.

**Decision.** The system prompt holds only instructions, the owner's memory and the rules about
passages; the passages go in their own `user` message wrapped in `<knowledge>`, placed just before the
owner's latest message (`modelMessages` in chat). Untrusted text placed between tags goes through
`neutralizeTags` (platform/llm/delimit.ts), which disarms only opening or closing tags with the
delimiter's own names plus role-like tags (`system`, `instructions`), in any case, with spaces or
zero-width characters; all other text stays as written. Attribute values (titles) use `attributeValue`.
Summaries, memory extraction and the memory context use the same helpers. The reply is rendered by the
typed Markdown renderer, so markup in a quote shows as text.

**Why.** Separation is a control outside the model; exact quotes keep answers readable and citations
checkable.

**Consequence.** A real model sees raw `<img …>` text in passages; it is harmless because nothing renders
HTML and no chat, summary or extraction call has tools. End-to-end runs now start from an empty test
database (global setup), and the simulated embeddings use signed hashing over four buckets per word, so
chance collisions between unrelated words stay below the 0.25 similarity floor as the test data grows.

## ADR-022: Phase 2 audit: isolate parsers, cap bodies while streaming, pasted text is not owner-stated (Accepted 2026-11-29)

**Context.** The phase 2 review (frontend, backend and security) found two ways hostile content could
stall the server (quadratic HTML regexes, PDF decompression bombs whose timeout did not stop the work),
uploads buffered before their size was checked, and pasted outside text inside an owner message being
saved as an active owner-stated memory.

**Decision.**

- Web pages are read by a single forward pass (no backtracking regexes); hostile markup is linear.
- PDFs are parsed in a `worker_threads` worker with a 256 MB heap limit, terminated on timeout, and the
  document is always destroyed. Onboarding notes use the same reader with a page cap and a timeout.
  Remaining risk: decompressed buffers live outside the V8 heap, so a bomb can still use memory until
  the timeout ends the worker. Accepted for release 1 (single owner who adds the file); revisit if a
  sandbox service is added (task 8.2).
- Multipart bodies are counted while they stream and cut off at the limit; a missing or invalid
  Content-Length no longer skips the check.
- An extracted fact from an owner message is owner-stated only when the message does not look pasted
  (over 600 characters, quoted lines, mail headers or code fences); otherwise it is an inferred
  candidate for review. Loosely phrased secrets (PIN, passphrase, recovery codes, Google keys, JWTs)
  are dropped.
- Memory extraction stays in-process after the reply for now; making it a durable, retried workflow
  with an outbox row belongs to task 4.1, which builds the workflow runtime.

**Consequence.** Some genuine long owner messages produce candidates instead of active memories; the
owner accepts them in the review inbox.

## ADR-023: Vector search uses the HNSW index with iterative scanning; embedding happens outside transactions (Accepted 2026-11-29)

**Context.** The phase 2 audit found that knowledge and memory vector search ordered by a
correlated subquery or by distance plus id, a shape the HNSW index cannot serve, so every search
compared the query with every stored vector. Ingestion inserted passages and vectors one row at a
time inside one transaction that also waited on the embedding provider.

**Decision.**

- Nearest-neighbour queries order by `embedding <=> query` alone with a limit, inside a
  `materialized` CTE; eligibility (current version, ready, collection, document, allowed memory ids)
  is a per-row filter. `hnsw.iterative_scan = relaxed_order` is set for the transaction so filters
  and row-level security cannot starve the result, and the outer query sorts the few rows exactly.
  Checked with `explain analyze` on 20 000 synthetic 1024-dimension vectors: with a broad filter the
  plan is an HNSW index scan (about 5 ms); with a filter matching 5% of rows the planner prefers an
  exact scan, which is the better plan there. Small test tables always plan a sequential scan, so
  the suite tests results, not plans.
- Passages are inserted with one `unnest` statement. Indexing reads the passages without vectors in
  one short transaction, embeds them in batches of 32 with no transaction open, then stores all
  vectors in one statement. The document becomes ready only if the embedded version is still
  current; a newer version's own indexing sets the status otherwise.

**Consequence.** Search cost grows with the index, not with the number of passages. Recall depends
on HNSW settings (defaults: m 16, ef_construction 64, ef_search 40); tune with real data.

## ADR-024: Links in replies show their host and ask before opening (Accepted 2026-11-29)

**Context.** A reply can be shaped by untrusted passages, which may plant a link whose address
carries private text out in its path or query when clicked.

**Decision.** Every web link in a reply shows its real host next to its label (unless the label is
the address or the host), and a click opens a dialog with the full address, Cancel and Open link.
Applied to all reply links, not only replies that used passages, so the rule is simple and holds
for memories and future tool output as well.

**Consequence.** One extra click to follow a link from a reply.

## ADR-025: Memory filters use a native select; the project filter waits for project records (Accepted 2026-11-29)

**Context.** The memory explorer needs trust, project and status filters (design 04 section 9),
inline on desktop and in a sheet on phones (design 06). There was no Select component yet, and
memories have no project link until project records exist (ADR-017).

**Decision.** The Select from design 02 is a styled native `select` with a chevron: it gives
type-ahead, full keyboard and screen-reader support and the platform picker on touch devices
without a custom menu. The explorer filters by source (trust) and status (in use or expired; an
expired memory is never used in chats). The project filter is added with project records in
phase 3 (tasks 3.1 and 3.2), when memories gain a real project reference.

**Consequence.** The option list follows the platform's look rather than the menu style; a custom
listbox can replace it later behind the same component interface.

**Update (2026-12-13).** The project filter is built (task 9.2): it lists every project and uses the
memories endpoint's `project` query; while the project list loads only "Any project" is offered.

## ADR-026: Memory sources keep a short excerpt that goes with the conversation (Accepted 2026-11-29)

**Context.** MEM-8 and design 04 sections 9 and 10 ask for a memory's sources and the source
excerpt on review cards. An excerpt is a copy of the owner's words, so it must not outlive the
conversation it came from, and it must not carry secrets.

**Decision.** `memory_sources` (migration 0012, row-level security) holds one row per origin:
kind (conversation, onboarding, owner entry, correction, document), optional conversation and
message references whose foreign keys cascade on delete (composite with the owner id, because a
foreign key ignores row-level security; migration 0014), an optional reference to another record
without a foreign key across modules, and an excerpt of at most 280 characters. The source text is redacted before it is
shortened: every secret pattern of the extraction filter, whole private key blocks, and everything
after a password-like keyword to the end of its line or sentence become "[withheld]". Accepting a candidate keeps
its sources (same row); a correction adds a "correction" source to the new version; the memory
sheet lists the sources of every version. A repeated duplicate does not add a source.

Rejected candidates are kept (with their excerpt) so the same words are not proposed again; deleting
the conversation or message removes the excerpt.

**Consequence.** Deleting a conversation, or editing or deleting the message, removes its excerpts while the memory stays (it then
shows "no record of where this came from" if it had no other source). Memories saved before
migration 0012 have no sources.

## ADR-027: Memory route and embedding model naming follow the code; supersession gets its foreign key (Accepted 2026-11-29)

**Context.** The phase 2 review found three differences between architecture docs and code:
the candidates route (`/memory-candidates` in the docs, `/memories/candidates` in code), a
`model_version` column on `memory_embeddings` that the code folds into `model`, and the
`supersedes_id` reference that the code had no foreign key for.

**Decision.** The route stays nested under `/memories` (it is a view of memories with status
candidate) and `model` holds the versioned model identifier, so re-embedding on a model change
works the same; the docs are updated. The foreign key is added (migration 0013, `ON DELETE SET
NULL`, `NOT VALID` so older rows written before it do not block the migration).

**Consequence.** Deleting a memory version leaves later versions in place with no predecessor
reference; the explorer's delete already removes the whole chain behind the current version.

## ADR-028: Project health is rule based; projects carry a version; no project members in release 1 (Accepted 2026-11-30)

**Context.** PRJ-5 asks Sage to detect stale and troubled projects, design 04 shows a health pill
with a reason, and the data model lists `project_members`. Architecture 02 asks mutable records to
carry a `version` and record-creating writes to need an `Idempotency-Key`.

**Decision.** Health is computed by code from stored records only, never by a model, in this
order: paused, completed or archived is _inactive_; an open milestone past its due date or a passed
target date is _off track_; an open milestone due within 7 days or an open risk that is high in both
likelihood and impact is _at risk_; no activity for 14 days is _stale_; otherwise _on track_. Each
level lists the records behind it as reasons. "Today" is the owner's profile time zone. Projects
carry a `version` (migration 0016); an edit names the version it read and a stale one is refused
with 409. Milestones and risks are small rows edited one field at a time under a row lock, so they
have no version. Decisions are a log and are never edited. Creating a project, milestone, decision
or risk requires an `Idempotency-Key`; a repeat replays the first answer. Every change writes a
`project_activities` row in the same transaction, with a summary written by code. Release 1 has a
single owner, so `project_members` is not created; child rows reference (project, owner) together,
so a foreign key can never point at another owner's project.

**Why.** Rules are explainable and testable and cost no model quota; the thresholds are module
constants that can be tuned. A version on the record a screen edits as a whole prevents lost
updates without burdening single-field toggles.

**Consequence.** Health reflects tasks only after task 3.3 adds them (blocked tasks then join the
at-risk rule). `project_members` arrives only if sharing is ever added.

**Update (2026-11-30, task 3.7).** Task work is project activity: the latest task change or task
event (comments included) counts toward a project's last activity, read at query time from the tasks
module rather than written to the project row, so task writes take no lock on projects. A blocked
task makes an active project at risk, naming up to five blocked tasks.

## ADR-029: Project status reports are written by code from stored records (Accepted 2026-11-30)

**Context.** PRJ-4 asks for a status report, and its acceptance requires every statement to map
to a stored record and an empty period to say there was none. Design 04 shows each report line with
a source chip.

**Decision.** `GET /api/v1/projects/{id}/report` builds the report in code from the project
detail: status and health with its reasons, every milestone (done or open), activity and decisions
from the last 7 days, and open risks. Each line carries `{ kind, id }` of the record it states;
health lines name the project record, whose health is itself computed from records (ADR-028). A
section with nothing to report says so. The project screen keeps its tab in the address
(`?tab=`), so a source chip opens the record's tab. A model may later rephrase the report, but only
over these lines and keeping each source; "Save to documents" follows with the knowledge save path.

**Why.** It meets the acceptance rule by construction, costs no model quota, and is testable.

**Update (2026-11-30, task 3.2).** The next recommended action (PRJ-4) is also chosen by code, in
a fixed order: a paused, completed or archived project; the earliest overdue milestone; an open
high-impact risk with no mitigation; no milestones yet; 14 days without activity; no objective;
the next open milestone; all milestones done. It comes with the project detail as one report line
with its source, shows on the Overview, and closes the status report. "Create task from
recommendation" follows with tasks (3.3).

**Update (2026-11-30, task 3.7 B7).** Report dates (its day, file name, activity and completion
dates) are the owner's, in their profile time zone (UTC when none is set); the report carries that
`day`. The report reads the period's activity on its own, up to 200 rows, instead of the 50 latest
rows the project screen shows, and a longer period ends with a line counting the changes left out.

## ADR-030: A project's documents live in one collection made on first use (Accepted 2026-11-30)

**Context.** Design 04 section 8 gives each project a Documents tab ("project knowledge
collection") with "Add document", and the status report sheet a "Save to documents" action.
Collections already carry an optional `project_id` (migration 0017).

**Decision.** A project has at most one collection, made the first time it is needed ("Add
document" or "Save to documents") and named after the project; if the owner already has a
collection with that name, Sage uses "{name} (project)" and never takes over the owner's own
collection. Creation is serialised per project with a transaction-scoped advisory lock, so
concurrent first uploads make one collection. `POST /projects/{id}/collection` finds or makes it
and returns the same collection on repeat, so it needs no Idempotency-Key. "Save to documents"
(`POST /projects/{id}/report/document`) builds the report on the server from stored records,
writes it as Markdown ("Status report {date}.md") and ingests it like an upload; the same report
saved twice is skipped as an exact duplicate (KB-2), which makes a retry harmless. Renaming a
project does not rename its collection.

**Why.** It reuses ingestion, search and the document view unchanged, and the server never trusts
report text sent by the browser.

**Revisit** when collections can be renamed or several collections per project are needed.

## ADR-031: Tasks: open statuses, timeframes, one level of subtasks, cycle check under a lock (Accepted 2026-11-30)

**Context.** TSK-1 to TSK-5 ask for task states, scheduling, subtasks, dependencies with cycles
rejected, comments, an event history and five views. The PRD acceptance asks a task made from
"this weekend" to carry that timeframe, and a retried request to create no second task. The data
model lists `tasks`, `task_dependencies`, `task_comments` and `task_events` without columns.

**Decision.** A task has a `scheduled_on` (first day to work on it) and a `due_date`; together they
are its timeframe ("this weekend" is Saturday to Sunday), and neither is ever filled in by guess
(TSK-7). Inbox, planned, in progress and blocked are _open_; completed, cancelled and archived are
not. Views list top-level tasks only: Inbox is status inbox; Today is open work due or scheduled
on or before the owner's today (so overdue work stays in sight, TSK-8); Upcoming is open work
whose dates are all after today; In progress and Completed follow the status. "Overdue" is open
with a due date before today, in the owner's profile time zone. Completing sets `completed_at`
and leaving "completed" clears it (a check constraint keeps the two in step). Subtasks are one
level deep, always take their parent's project and are deleted with it. A dependency means "this
task waits for that one"; adding one takes a per-owner transaction-scoped advisory lock, then a
recursive query refuses any link that would close a loop (409 `dependency_cycle`), so two
opposite links made at once cannot both pass. Adding an existing dependency is a no-op, so it needs
no Idempotency-Key; creating a task or a comment does. Tasks carry a `version` like projects. Every
change writes a task event in the same transaction, stamped with `clock_timestamp()` so events of
one edit keep their order. A blocked task is not refused completion: open dependencies are counted
and shown, and the owner decides. Deleting a project only unlinks its tasks.

**Why.** It meets the views and acceptance rules with plain SQL and no model, keeps the cycle check
correct under concurrency, and leaves room for deeper nesting later without a migration.

**Revisit** if the owner wants nested subtasks, recurring tasks, or completion refused while
dependencies are open.

## ADR-032: Undated planned tasks show in Upcoming; an "open" list and title search (Accepted 2026-11-30)

**Context.** Under ADR-031 a task moved from the inbox to "planned" without a date appeared in
none of the five views, so planning a task hid it. The project Tasks tab needs a project's open
tasks whatever their dates, and the dependency picker in the task sheet needs to find any open
task by its title.

**Decision.** Upcoming also lists planned tasks with no start or due date, after the dated ones.
The list endpoint accepts `view=open` (every open top-level task; not a tab on the Tasks screen)
and an optional `search` of up to 100 characters, matched as literal words in the title ignoring
case (like-pattern characters are escaped). Both keep the existing project and priority filters.

**Why.** Nothing the owner planned can drop out of sight, and the screens get what they need from
the one list endpoint without a second query shape.

**Revisit** if the owner wants a separate "Anytime" view or full-text search over descriptions.

## ADR-033: Bulk task changes are one all-or-nothing request; selection is a mode (Accepted 2026-11-30)

**Context.** The Tasks screen needs a bulk bar (design 04, section 6): set status, set due date, move
to project and delete for many tasks at once. The task row's checkbox already completes the task, and
hover-only controls are not allowed on touch screens.

**Decision.** `POST /api/v1/tasks/bulk` takes up to 200 distinct task IDs and one change (`status`,
`due_date`, `project` or `delete`) and applies it in one transaction: tasks are locked in ID order (so
two bulk changes cannot deadlock), every task goes through the same checks and writes the same events
as a single edit, and if one task refuses the change (a subtask moved on its own, a due date before
its start date, a task that does not exist) nothing is written. Setting a value twice gives the same
result and a delete skips tasks already gone, so the request needs no Idempotency-Key. On screen, a
`ghost sm` "Select" button in the list toolbar turns on selection mode: row checkboxes and titles then
select instead of completing or opening, "Select all" covers the visible list, and the bar sticks to
the bottom of the content (above the phone bottom bar). Delete asks first; the other changes offer
Undo, which puts each task back to its own earlier value (one bulk change per earlier value).

**Why.** One request keeps the change atomic and fast, reuses the single-task rules instead of
copying them, and the selection mode keeps completing a task one tap away outside of it.

**Revisit** if the owner wants partial success (apply to the tasks that accept the change), bulk
priority changes, or selection by long press on phones.

## ADR-034: Converting a task to a milestone archives the task; full task page at `/tasks/[id]` (Accepted 2026-11-30)

**Context.** The task sheet menu offers "Convert to project milestone" and "Open in full page"
(design 04, section 6), but the documents do not say what conversion does to the task, which tasks
can be converted, or where the full page lives.

**Decision.** `POST /api/v1/tasks/{id}/convert-to-milestone` with the task's `version` adds a
milestone to the task's project with the task's title (cut to the milestone limit of 200 characters)
and due date, completed when the task was completed, and archives the task in the same transaction,
so its comments and history stay. The project gets the usual "milestone added" activity and the task
gets a history entry naming the milestone. It is refused (409 `not_convertible`, with the reason) for
a subtask, a task without a project, an archived task, a task with open subtasks, and a task other
open tasks wait for, because an archived task would block them for good. A stale version is a 409
`version_conflict`, so a repeated request never adds a second milestone and needs no
Idempotency-Key. The sheet shows the action only where it can succeed and asks first. "Open in full
page" is an icon link at the top of the sheet to `/tasks/{id}`, which shows the same detail on its
own page; deleting or converting there returns to Tasks.

**Why.** Archiving keeps the record and is reversible, the refusals keep dependencies and subtasks
meaningful, and one page component shared with the sheet avoids two copies of the task detail.

**Revisit** if the owner wants the task deleted instead, subtasks turned into milestones too, or a
link from the milestone back to the archived task.

## ADR-035: Tasks from conversation: the model names the words, code sets the dates (Accepted 2026-11-30)

**Context.** TSK-6 asks chat to create a task from a message, with title, project and timeframe;
TSK-7 forbids inventing a deadline and asks Sage to ask instead. A model that fills in dates itself
can invent one, and the acceptance case ("Review the onboarding flow this weekend") must give the
weekend timeframe every time.

**Decision.** Chat offers a `tasks.create` tool (risk `internal_write`, effect `none`) whose input
holds the title, the project _name_ and the timeframe _as the owner's own words_, never dates. Code
then: keeps the timeframe only if those words appear in the owner's latest message; resolves them
with fixed rules in the owner's time zone (`resolveTimeframe`): today, tonight, tomorrow, this or next
weekend (Saturday to Sunday, starting today when already in it), this or next week (Monday to Sunday,
starting today), a weekday ("Friday", "by Friday": its next occurrence, today included), a calendar
day ("14 December", ISO dates; the next one on or after today), end of the month, "in N days or
weeks" up to ten years; a leading "by", "for" or "over" is ignored. Anything else, including "next
Friday" (read two ways), "soon" and past or impossible dates, is _unclear_: the task is created
without dates and the reply asks for the date. The project is linked only when the name matches one
of the owner's existing projects; no project is created. The tool's idempotency key comes from the
owner's message ID, so a retried request creates no second task. The confirmation is written from the
stored task, not by the model.

**Why.** Fixed rules make the timeframe testable and impossible to invent, and keeping the model to
naming words is within what small free models do reliably.

**Revisit** if the owner wants other phrases (quarters, "end of the sprint" with sprint dates), times
of day, or weeks that start on Sunday.

## ADR-036: Chat tool calls: one model call, confirmations from code, blocks stored with the reply (Accepted 2026-11-30)

**Context.** Task 3.4 is the first tool chat offers. The agent loop (architecture 04) is built for
multi-step runs; a chat request that creates a task needs one step, and ADR-035 requires the reply
to come from the stored task, not the model.

**Decision.** A chat reply makes one model call with the chat tools offered. When the model calls
tools, at most three run through the tool executor (owner permission from `tool_permissions`; with
no row, read and internal-write tools run, others ask; every outcome audited) and the reply text is
the tools' confirmations; the model's own text is dropped. Each call becomes a tool block stored on
the reply (`conversation_messages.tool_blocks`, migration 0019) and sent with the `done` event. A
reply that read document passages still gets the tools, but runs them tainted: taint only adds
approval to tools that can send data out (security 06), and chat tools change only Sage. The
simulated model answers task-like messages with a `tasks.create` call and names a project only when
exactly one listed project fits. The owner's project names reach the model as delimited data.

**Why.** Keeps the reply honest and testable without a second model call, and leaves the agent loop
for multi-step work (Phase 4).

**Revisit** when chat needs multi-step tools or tools that require approval mid-reply.

**Update (2026-11-30, task 3.7).** A tainted run may change nothing, even inside Sage, that the
owner did not ask for: the executor refuses a non-read tool in a tainted run unless the call is an
explicit request. Chat derives that from the owner's own message, never from the model: the message
uses task words (task, to-do, remind, remember to, don't forget, on or to my list), or at least 60%
of the title's words are the owner's own (the PRD case "Review the onboarding flow this weekend"). A task made in a
reply that read documents says so in its history. Each tool call of a reply has its own
idempotency key (message and call position), so two tasks asked for at once are both made and a
retry of the message repeats neither.

## ADR-037: Home loads each section on its own; later sections say plainly that nothing is there yet (Accepted 2026-11-30)

**Context.** HOME-1 asks for briefing, approvals, tasks, running work, notifications, project health
and suggestions, each with loading, empty, error and refresh states. Briefings (task 6.3),
notifications (task 4.4) and suggestions (task 7.2) are built later. Project health needs the next
action per project, which only the project detail computed.

**Decision.** Home reads each live section from its own endpoint (approvals, the Today task view,
`/activity?filter=running`, and a new `/projects/overview` with health and next action for active
projects, worst health first, at most five plus a total), so one failing source never blanks the
others. Pull to refresh reloads them all; the approvals reload when the approvals sheet closes
(shell overlay context). The heading is rendered on the server from the owner's profile: "Good
morning/afternoon/evening" by the owner's local hour (05, 12, 18) and the date in their time zone;
"Add task" defaults to that date. The briefing, suggestions and notifications cards show a plain
empty state with no action until their tasks land; "Generate now" and "Regenerate" come with 6.3.
Until onboarding is finished, Home shows a "Set up Sage" prompt. On phones approvals scroll as a snap
carousel and card headings stick under the top bar.

**Why.** Independent sections match the data-state rules and keep the dashboard useful when one
source fails; offering actions that cannot work yet would mislead the owner.

**Revisit** when the briefing, notifications and suggestions exist (tasks 4.4, 6.3, 7.2), or if Home
needs more than four requests on load.

## ADR-038: Run detail reads recorded steps; chat runs retry in their chat (Accepted 2026-11-30)

**Context.** Task 3.6 adds run detail (design 04, section 18). Chat replies are recorded as runs when
the reply ends (ADR-016, task 1.12), and their tool calls were written only to the audit log. Step
rows hold ids and counts, never personal content (usage service header). Workflows and the outbox
arrive in phase 4.

**Decision.** A reply's tool calls are recorded as `tool` steps after its model step, with the tool
id and outcome in the step's `content` (no input or output), and the run keeps the taint flag. The
run row is backdated by the reply's duration so `updated_at - created_at` is the run's duration.
Run detail shows the header, approvals the run asked for (target hidden until Show), and the step
timeline a page at a time; a step's Details shows its counts and outcome, since no content is kept to
blur. Cancel sets `cancel_requested` on an unfinished run (409 once finished); the phase 4 driver
honours it at its next step. Retry for a failed chat run opens its chat, where Retry already exists.
The activity tabs All, Agent runs, Tool calls, Workflows and Errors filter runs on the server.

The Approvals tab lists every approval request through an approvals-module endpoint
(`/api/v1/approvals/history`, target left out), so the activity module never reads that table. The
status, source and date filters narrow runs on the server; dates are the owner's local days, sent as
instants, and a malformed filter is a 400.

**Revisit** when workflows record their own steps (phase 4) or when step content is needed for
debugging, which would need the blurred input and output view and a retention rule.

## ADR-039: Projects read tasks through a port; concurrent-write database errors are 503 or 409 (Accepted 2026-11-30)

**Context.** The phase 3 audit found the projects and tasks services importing each other: tasks
needs project names, lookups and milestone creation; project cards need open task counts and task
signals for health. Separately, races between concurrent writes (a deadlock between convert and
project delete, a dependency added to a task being deleted) surfaced as a generic 500.

**Decision.** Tasks depends on projects, never the reverse. The projects service defines a
`ProjectTaskReader` port (open task counts and task signals per project); the tasks module provides
`projectTaskReader`, and the project route files, as the composition root, pass it to the projects
endpoints. A lint rule (`NEVER_IMPORTS` in the ESLint config) forbids projects from importing tasks.
The shared error mapper answers Postgres deadlocks and serialization failures (`40P01`, `40001`) with
503 and `Retry-After: 1`, and a foreign key violation from a vanished row (`23503`) with 409
`changed_concurrently`; other database errors stay a generic 500 with no details.

**Revisit** if a third module needs project task data (consider a small coordinator module), or if a
foreign key violation turns out to signal a programming error somewhere rather than a race.

## ADR-040: Background work runs from a Postgres work table; the workflow engine plugs in behind it (Accepted 2026-11-30)

**Context.** Task 4.1 needs durable background work (WF-1 to WF-6): agent runs, memory extraction and
document ingestion that survive a closed browser and a crashed process, retry with back-off, never
repeat finished work, and leave a dead-letter list with Retry. Architecture 07 asks for an outbox row
written with the change, a dispatcher that starts the work, and history kept in our own database
because the platform keeps finished run data for one day. ADR-004 picked Vercel Workflows and asked
that definitions stay thin so the engine can be replaced. The restart-resume behaviour of the
engine's local mode is still unverified (spike 3).

**Decision.** One table, `workflow_records` (migration 0020), is the outbox, the lease and the
history. A change and its follow-up work are inserted in the same transaction (`enqueueWorkflow`),
one record per kind and subject (a unique key, so repeats add nothing). The dispatcher
(`dispatchDue`) lists due records through a read-only policy that sees only due rows when
`app.dispatcher` is set, then claims each inside its owner's transaction with a conditional update
(attempt counted, lease set); the handler runs outside any transaction; the outcome is written fenced
by the attempt number, so a worker whose lease lapsed cannot overwrite a newer attempt. Failures back
off 30 s doubling to an hour; a `PermanentWorkflowError` or the last allowed attempt moves the record
to `dead` with a stable error code (never a message). A lapsed lease is claimed again, or buried as
`lease_expired` when no attempts are left. Records hold ids only. Handlers live in `src/workflows/`
and call module services; `kickDispatcher` runs due work in-process after the queuing transaction
commits. Memory extraction is the first workflow: the chat reply and its extraction record are
written together, and the handler reads the owner's message by id (a deleted message ends the work
quietly). Re-running extraction is safe because saving skips exact duplicates.

The dead-letter list is `GET /api/v1/workflows/dead-letters`; `POST .../[id]/retry` queues an item
again with fresh attempts (same-origin check, rate limited, 404 for another owner's or a live item).

**Why.** It meets WF-3, WF-5 and WF-6 now with tests against real Postgres, keeps the history the
platform would drop, and leaves the engine choice open: on the hosted platform, a dispatch becomes a
workflow start and the same handlers become its steps, and work never depends on the engine's own
storage.

**Consequence.** Until the engine adapter and a scheduled dispatch exist, work runs in the web
process: a crash leaves the record running until its lease lapses (5 minutes) and the next kick
picks it up. Remaining in 4.1: agent runs and document ingestion as workflows, a dispatch trigger
that does not depend on new work arriving (the daily reconciler and signed-in requests, task 4.2),
the engine adapter with the restart check, and the dead-letter items under Activity, Errors.

**Revisit** when the engine adapter lands, or if dispatch load needs `SKIP LOCKED` batching.

## ADR-041: Document indexing is queued with the version and run by the request first (Accepted 2026-11-30)

**Context.** Task 4.1 asks for document ingestion as durable background work (WF-3). Until now an
upload saved the version and then built its search index in the same request; a process that stopped
in between left the document "processing" until the owner pressed Retry after ten minutes. The upload
screen and many tests rely on the request answering with a ready document.

**Decision.** Saving a version also writes a `document_indexing` record (subject: the version, input:
document and version ids, three attempts) in the same transaction, queued five minutes ahead.
The request then runs it at once through `runWorkflowNow`, which claims the record by subject under the
same lease, fencing and outcome rules as the dispatcher. The dispatcher only takes the record over when
the request never claimed it (the five minutes pass) or stopped while holding it (the lease lapses).
An embedding failure still shows on the document as "failed" with Retry (KB-3), and the record ends as
succeeded: the owner's Retry, not a silent back-off, decides the next attempt. Owner-started Retry and
re-index keep running in the request.

Signed-in page loads nudge the dispatcher (at most once a minute per process), so a takeover, a
retry or a lapsed lease runs on the owner's next visit even when no new work arrives. The daily
reconciler (task 4.2) adds the trigger that does not need a visit.

**Why.** Uploads stay as fast and predictable as before, nothing that was saved can be left
unindexed, and the engine adapter later only replaces the dispatcher, not the knowledge code.

**Revisit** when the hosted workflow engine adapter lands, or if indexing large documents needs to
leave the request entirely (then the upload answers "processing" and the screen polls).

## ADR-042: Time triggers are wall-clock times in the owner's zone, one run per local day (Accepted 2026-11-30)

**Context.** Task 4.2 and the AUT acceptance ask that a daily automation runs once a day in the
owner's time zone, including across a daylight-saving change. The editor (design 04 section 15)
shows a readable preview and the next three runs.

**Decision.** A time trigger is `{ frequency: daily | weekdays | weekly, time: "HH:MM", days? }`
(`src/contracts/automations.ts`), read in the owner's profile time zone. `occurrencesBetween` gives
exactly one instant per local day the schedule covers, computed with the platform's `Intl` time zone
data (no date library). A wall time skipped by a spring-forward change runs the same amount later
(02:30 becomes 03:30); a wall time shown twice in a fall-back change runs once, at the first showing.
Weekdays are the owner's calendar days, not UTC days. Windows over 400 days are refused. Occurrences
will be stored unique per automation and instant (architecture 03), so planning twice is harmless.

**Why.** Exact instants per local day make "once per day" a property of the plan rather than of
the timing of the cron, and the two change rules match what people expect from alarms and calendars.

**Revisit** if the owner wants intervals shorter than a day, or "last day of the month" rules.

## ADR-043: Automation runs are planned by a daily reconciler and act in the run's transaction (Accepted 2026-11-30)

**Context.** Task 4.2 needs scheduled automations to run once per occurrence on a platform cron that
fires once a day with about an hour of imprecision (architecture 07 section 2), and AUT acceptance
asks that duplicates run once.

**Decision.** `automation_definitions` holds the trigger and action as validated JSON
(`automationTriggerSchema`, `automationActionSchema`); `automation_runs` holds one row per automation
and scheduled instant (unique), with ids and codes only (migration 0022, owner row-level security).
The reconciler (`reconcileAll`) reads active automations across owners through a read-only policy
that shows nothing else (`app.reconciler`), then plans each owner's next 26 hours inside that owner's
transaction: each new run is written with an `automation_run` workflow record that waits until the
run's time. Repeating the plan adds nothing. It runs from `GET /api/v1/cron/daily` (Bearer
`CRON_SECRET`, compared in constant time; the route refuses every call when no secret is set, and
production refuses to start without one) and, in case the cron is missed, on a signed-in visit at
most once an hour per process. On waking, a run locks its row, checks it is still wanted (automation
active, schedule still has this instant in the owner's current zone) or ends as `skipped` with a
code, and otherwise carries out its action and marks itself completed in the same transaction, so a
retry after a crash never acts twice. The first action is "Create task"; agent, briefing and notify
actions, the editor, test runs, failure counting and auto-pause follow in task 4.3.

**Why.** Exactly-once comes from a unique row and one transaction rather than from cron timing, and
the reconciler sees no more than it needs.

**Revisit** when event and condition triggers arrive (task 4.3 and phase 5), or with the hosted
workflow engine adapter (runs then sleep in the engine instead of a delayed record).

## ADR-044: Automation management, dry test runs and auto-pause (Accepted 2026-11-30)

**Context.** Task 4.3 asks for an editor, test run, activate, pause, history and auto-pause after
repeated failures (AUT-2 to AUT-6). A test run of an action that writes (create a task, later send
or change something) must not surprise the owner.

**Decision.** `/api/v1/automations` lists and creates (Idempotency-Key, drafts only);
`/automations/[id]` reads, edits and deletes; `/automations/[id]/status` activates, pauses or resumes;
`/automations/[id]/runs` is the history (newest first, future planned runs left out);
`/automations/[id]/test-run` records a `test` run and returns what the action would do without doing
it. Writes need the same origin and share a per-owner limit. Activating or editing an active
automation plans its runs at once; runs planned under an older schedule skip themselves when they
wake. The detail carries the readable schedule, the next three runs and the estimate (runs and
background events a month; model tokens per run, zero for "Create task"). A run's action executes
in a savepoint: a failure undoes the action alone, marks the run `failed` (`action_failed`) and
counts it; the third failure in a row pauses the automation with `paused_reason =
repeated_failures`. Resuming clears the count. Telling the owner about the pause joins the
notifications work (task 4.4); until then the editor's banner shows it.

**Why.** A dry test run is safe for every action kind, including the ones that will send or change
things outside Sage; acting for real is what activation is for.

**Revisit** when the agent action arrives: its test run may run the agent read-only and show the
result.

## ADR-045: Automation editor scope for the first action (Accepted 2026-11-30)

**Context.** Design 04 section 15 describes a builder with When, If and Then, a Runs tab with Retry
on failures, and a row menu with Run now. Only schedule triggers and the "Create task" action exist
(ADR-044); conditions and manual runs have no contract yet.

**Decision.** The editor shows the sections that have something to set: Name, 1 When (Every day,
Weekdays or Chosen days, time, readable preview from the shared `describeSchedule`, next three runs
from the server while the form matches the saved schedule) and 2 Then (action and task title). The
If section, permissions list and notification rule are added with the event and condition triggers
and the actions that need them. A new automation is saved as a draft on the first Save, Test run or
Activate; Test run and Activate save pending changes first, so they act on what is on screen. The
row menu has Edit, Run now, Duplicate (a draft copy) and Delete; Run now and the Runs tab Retry
are manual runs (ADR-046). The summary is a side card from 1024 px and a collapsible
bar pinned above the actions below that (design 06).

**Why.** Controls without behaviour behind them would mislead the owner; each one joins when it works.

**Revisit** when the agent, briefing or notify actions or event triggers arrive (tasks 4.4, 6.x).

## ADR-046: Manual runs for Run now and Retry (Accepted 2026-11-30)

**Context.** The row menu offers Run now and a failed run offers Retry (design 04 sections 14 and
15). Unlike a test run, both are expected to act.

**Decision.** A third run reason, `manual` (migration 0023 widens the check). `POST
/api/v1/automations/[id]/run` records a manual run for now and queues its `automation_run` work
with a one-minute delay in the same transaction, then carries it out in the same request through
`runWorkflowNow` with the run workflow's handler (passed in by the route, so the automations
module does not depend on the workflow wiring). The answer is the run's status: `completed`,
`failed`, or `scheduled` when the request could not take it, in which case the dispatcher takes
over after the delay. A manual run acts whatever the automation's status (the owner asked for it
explicitly), is never skipped as stale, and counts toward the automatic pause like any other
failure. Retry is Run now from a failed run; the failed run stays in the history.

**Why.** The owner sees the result at once, and a stopped request still leaves the work to finish
exactly once under the existing lease rules (ADR-040, ADR-041).

## ADR-047: Notifications: rules, cooldown, quiet hours and deliveries as background work (Accepted 2026-11-30)

**Context.** Task 4.4 asks for an in-app inbox, browser push and email with priorities,
deduplication, cooldowns, a daily limit, quiet hours and rules per type and channel (NTF-1 to
NTF-5). Acceptance: during quiet hours only urgent items are delivered, and the same condition does
not notify twice within its cooldown. The data model names `notifications`, `notification_rules`,
`notification_deliveries` and `push_subscriptions`. Real Web Push and Resend need keys (label deploy).

**Decision.** Migration 0024 adds the four tables with owner row-level security. A module calls
`notify` inside its own transaction with a type, priority (low, normal, high, urgent), in-app title,
why-sent line, in-app link and a dedupe key for the condition. The type's rule (stored row, else the
defaults in `src/contracts/notifications.ts`) decides: muted records nothing; otherwise, under a
transaction advisory lock on owner and key, a notification with the same key inside the cooldown
means nothing new is recorded (concurrent calls record one). The notification is always stored
(`in_app` false hides it from the inbox when the owner turned the inbox off for the type) and each
of push and email that is on and whose threshold the priority meets gets a delivery row and a
`notification_delivery` workflow record. Non-urgent deliveries wait until the owner's quiet hours
end (wall times in the profile time zone through the shared schedule arithmetic, moved to
`src/server/platform/time/schedule.ts`, so daylight-saving changes behave like automation runs);
urgent ones go at once. When a delivery wakes it checks again: rule still on, not quiet (else
skipped `quiet_hours`), under the daily limit of push and email per local day with urgent ones not
counted (else `daily_limit`), an email address set (`no_address`) or a device present
(`no_device`); devices the push service reports gone are removed. Push and email carry only the
type's public title and an in-app path (NTF-5), never the in-app title. Delivery is at least once:
a crash after sending and before commit sends again. Preferences (quiet hours, daily limit, email
address) live under `notifications` in `user_settings.settings`, read field by field with defaults.
Types exist only with a producer: `automation_paused` (the third failure in a row, high priority,
once a day per automation) and `test` (Send test notification, one-minute cooldown); more join with
their features. The device card ("Get notified on this device") needs the service worker and joins
with task 4.5; the push subscription API is ready for it. Real Web Push (VAPID) and Resend adapters
are built with deployment; until then the simulators are used and production refuses to start.

**Why.** Recording the notification in the producer's transaction makes "notified exactly when it
happened" hold; making deliveries background work reuses the outbox's retry and lease rules and lets
quiet hours hold a send without a second scheduler.

**Revisit** when more producers arrive (approvals in background runs, briefings, research, price
watch), or if the owner wants held deliveries batched into one digest when quiet hours end.

## ADR-048: Installable app: shell-only service worker and offline page (Accepted 2026-11-30)

**Context.** Task 4.5 asks for an installable app (architecture 05 section 9, design 06): manifest,
service worker that caches the static shell only and **never** private API responses, share target
and offline capture. Pages are rendered on the server for the signed-in owner, so a cached page would
be a cached private response.

**Decision.** `src/app/manifest.ts` serves the manifest (standalone, icons including a maskable one,
splash and theme colour as hex conversions of the `--bg` token; the root layout sets `theme-color`
per colour scheme). `public/sw.js` is plain JavaScript, linted without type information: it caches
only same-origin GETs under `/_next/static/` (content-hashed) and `/icons/`, plus a self-contained
`public/offline.html` with token values copied in. Navigations always go to the network; when that
fails the offline page is shown. API calls are never intercepted. The cache name carries a version
and old caches are deleted on activate; `sw.js` is served `no-cache`. Registration happens in the
signed-in shell in production builds only. The shell shows the offline banner (design 04 section 23)
from the browser's online state. Push on a device: the rules page shows "Get notified on this
device"; "Turn on" asks the browser's permission (never on page load), subscribes with the push
provider's application server key (part of the settings response; the simulator makes a real P-256
key once per process) and registers the subscription; "Turn off" removes it. The worker shows a
pushed title and opens its in-app path on click; a payload without a title, or with a link that is
not a same-origin path, falls back to "Sage" and `/notifications`. The share target came with the `/capture` page and the offline capture queue
(ADR-049).

**Why.** Caching nothing private keeps sign-out and shared devices safe without cache clean-up, and
hashed build assets can be cached forever without serving a stale app.

**Revisit** if offline reading of recent items is wanted (it would need encrypted, per-owner storage
cleared on sign-out).

## ADR-049: Quick capture: share target, server storage and offline queue (Accepted 2026-11-30)

**Context.** Task 4.5 finishes the installable app with the `/capture` page, the share target
(MSG-1 entry, design 06) and offline capture "queued locally, sent later with an idempotency key,
and cleared on sign-out" (architecture 05 section 9). Until now Quick capture only kept text on the
device.

**Decision.** One `CaptureForm` serves the overlay (desktop) and `/capture` (phones; the bottom bar
opens the page when online and the overlay when offline, because the page itself needs the
network). Types: **Note** becomes a plain-text document in Knowledge (filed in the project's
collection when a project is chosen), named after its first line; the upload's content-hash
duplicate check makes a resend answer "duplicate" instead of a second copy. **Task** goes through
the tasks API with the capture's id as its Idempotency-Key; the first line is the title, the whole
text the description. **Ask Sage** needs the network: it starts a chat and puts the text in the
composer (tab storage, cleared on send and sign-out), so nothing reaches the model until the owner
sends it. A capture that cannot be sent (offline, signed out, 408/409/429/5xx) is queued in
`localStorage` with its id and synced oldest first when the shell loads and on the `online` event;
a refused capture (other 4xx) stays with the reason until the owner discards it. The manifest's
share target is a GET to `/capture` with `title`, `text` and `url`, which fill the field; nothing is
saved until Save, and the address is cleared after saving.

**Why.** Reusing the documents and tasks endpoints keeps one write path with its limits, origin
check and audit; GET keeps the share target working without a service-worker POST handler.

**Revisit** when shared WhatsApp exports arrive (4.5a: files need a POST share target), or if
shared text should land as memory candidates rather than documents.

## ADR-050: Shared messages: summarize and draft a reply, as sensitive data (Accepted 2026-11-30)

**Context.** MSG-1 and MSG-3 ask Sage to summarize a message shared from another app (for example
WhatsApp) or draft a reply that the owner sends themselves. The text is a third party's private
conversation and untrusted content.

**Decision.** Text that arrives through the share target makes the capture field "Message from
another app" with `secondary` Summarize and Draft a reply beside Save (design 04 section 13b).
Both call `POST /api/v1/messages/assist` (`summarize` or `reply`, up to 10,000 characters), which
checks the origin, allows 30 calls per owner in 10 minutes, and sends one tool-less request with
data class **sensitive**, so only providers allowed sensitive data can receive it and there is no
fallback to any other. The text sits inside `<message>` tags with those tags and role tags
neutralized. Nothing is stored: the answer is shown as plain text, a reply has Copy reply and the
note "Sage can't send this for you", and editing the text drops the answer. No route, tool or
integration can send a message (MSG-4).

**Why.** A stateless call keeps the private conversation out of storage unless the owner saves it,
and the sensitive data class reuses the router's existing provider rule instead of a new one.

**Revisit** when the chat export import (4.5a) lands: imported chats will need the same data class
on every model call that reads them.

## ADR-051: Chat exports are sensitive documents (Accepted 2026-12-05)

**Decision.** A WhatsApp chat export is uploaded through Knowledge → Upload like any text file
(design 04 section 13b); the dialog labels it "Sensitive". Extraction recognises a plain-text
export by its layout (`isChatExport`, Android and iPhone formats) rather than by file name, and
marks the document sensitive with a new `documents.is_sensitive` column (migration 0025, additive).
Once set it stays set for later versions. The flag travels with every search hit and chat source,
and each model call that reads document text takes its data class from it: chat replies use
`knowledgeDataClass(sources)` (sensitive when any passage is sensitive) and Summarize uses the
document's flag. The list shows a "Sensitive" badge with the type "Chat export"; the document view
shows the badge and a one-line explanation. The export is stored and searched as written; nothing
is sent anywhere (MSG-3, MSG-4).

**Why.** Content detection works for any export file name and language of the file name, and a
column on the document keeps one source of truth for every reader (search, chat, summary) instead
of each guessing from the media type.

**Revisit** if other sensitive sources (mail bodies, private code) become documents: the
architecture 04 table already counts private documents as sensitive, so the default for all
documents may move to sensitive once a provider that allows only personal data exists.

## ADR-052: Background agent runs: checkpoints, fenced slices and quota waits (Accepted 2026-12-05)

**Decision.** A background agent run is an `agent_runs` row with driver `workflow` plus one
`agent_run` workflow record (migration 0026, additive: `state`, `checkpoint_seq` and `resume_at` on
`agent_runs`, the new kind on `workflow_records`). `startBackgroundRun` writes both, with the first
checkpoint, in the caller's transaction. Each attempt runs one slice of the agent loop:

- The slice starts by moving the run to `running` and taking the next `checkpoint_seq`. Every step
  is recorded and checkpointed only while the run still holds that sequence, and every checkpoint
  renews the workflow lease. A worker that crashed or hung loses its lease; the dispatcher claims
  the work again and the new slice resumes from the last checkpoint. When the old worker wakes, its
  step, checkpoint and outcome are all refused (the sequence and the attempt fence), so it writes
  nothing.
- Tool calls keep their idempotency key across a resume (`runId:iteration:call`), so a tool that
  ran just before a crash can recognise the repeat.
- When every model route is at its limit the run becomes `awaiting_quota` with `resume_at`, and the
  handler ends the attempt as a wait (`resumeAt`): the work is queued for the reset time and the
  attempt is given back, so waiting never exhausts retries (architecture 07: "Background: sleep and
  resume"). A slice ends after 4 minutes (inside the 5-minute lease) and hands the run to a fresh
  attempt the same way; the run's total wall time still ends it (`limit_wall_time`).
- Cancelling a run that is queued or waiting ends it at once; a working run stops at its next step.
- The run detail shows "All models for this task are at today's limit. Resumes at HH:MM." while
  it waits (design 04 and 05, quota waiting state).

The production handler offers no tools yet; the first assistant that starts background runs (the
research agent, task 6.1) brings its registry. The interactive chat stays on its stream driver.

**Why.** Postgres already holds the outbox, lease and history (ADR-040), so the same records give
durable runs without a second engine. Fencing by sequence number rather than by time makes a stale
worker harmless even when clocks or leases disagree.

**Revisit** when the hosted workflow engine is adopted: a slice maps onto one engine step, and the
checkpoint stays the source of truth.

## ADR-053: Chat handoff to a background run (Accepted 2026-12-05)

**Decision.** The chat's quota banner offers "Run in background when available" (design 04 section
5). `POST /api/v1/conversations/{id}/background` locks the conversation and starts one workflow-driven
agent run (ADR-052) for the chat's last owner message; asking again while it runs returns the same
run. The run's messages are built like a chat reply (instructions, retrieved memory, project names,
the last 30 messages) but without fresh document passages: their citations are checked against
the passages at reply time, which a run that answers hours later cannot do honestly. Run state now
carries its data class (default `personal`, and older checkpoints read as `personal`); a handoff is
`sensitive` when the chat's document, or any document an earlier reply cited, is sensitive
(ADR-051). When the run completes, its answer is saved to the chat in the same transaction that
marks the run completed; a chat deleted meanwhile is skipped. The conversation response includes
`backgroundRun` while that run belongs to the latest message; the chat shows "Moved to background"
with "View progress" (and the resume time while it waits for quota), polls every 5 s until the
answer arrives, and refuses new or edited messages meanwhile (409 `background_answer_pending`, the
composer and Edit are disabled) so the answer cannot land after the wrong question. A run that
fails or is cancelled shows "The background answer did not finish" with a link to its details.

**Why.** It reuses the durable run, the dispatcher and the run detail page from 4.6 without a
second path, and it keeps the answer honest: no unverifiable citations, no model call under a lower
data class than the chat itself used.

**Revisit** with plan cards (AGT-3): their "Run in background" action starts the same kind of run
with the plan attached, and a background answer may then carry citations from passages stored with
the run.

## ADR-054: Background runs pause for approvals (Accepted 2026-12-05)

**Decision.** When the executor answers `needs_approval` inside a background run, the run's slice
records an approval request for that exact action (same action hash as the executor checks) and
the run stops as `awaiting_approval`; the attempt ends as a wait until the request's expiry plus a
few seconds, so a pause never uses up retries. Deciding a request returns its run, and the decide
endpoint wakes that run's waiting work so it continues at once. On resume the loop retries the
waiting call: an approval is consumed and the action runs once; a request that is still pending
keeps the run waiting without a second request; a rejected or expired request turns the call into
`denied`, so the run continues without the action and its answer says so (AGT-7). A stream-driven
chat run has no workflow record, so waking it changes nothing.

**Why.** The approval rules stay in one place (the executor and the approvals service); the
workflow only adds the wait and the wake, and an unanswered request cannot hold a run forever.

**Revisit** when notifications for approvals arrive with the first background assistant (6.1): the
owner should be told that a run is waiting for them.

## ADR-055: Waking running work, abandoned runs, Cancel and lanes for background runs (Accepted 2026-12-05)

**Decision.** (1) Waking work whose attempt is still running sets `is_wake_requested` on its
workflow record instead of doing nothing; when that attempt ends as a wait, the work is due at once
and the flag is cleared (every claim clears it too). An approval decided while the slice that asked
for it is still finishing is therefore seen at once rather than after the request has expired.
(2) The dispatcher takes per-kind `onBuried` handlers that run in the same transaction that buries
work whose last attempt's worker stopped; for agent runs it ends the run as `cancelled` when the
owner had asked for that, otherwise `failed` with `lease_expired`. (3) The owner's Cancel ends a
background run that is queued, waiting for quota or waiting for an approval at once, expires the
run's open approval requests, and makes its workflow record due now; a running run with no live
worker is then settled (cancelled at its first step) at the next dispatch. (4) The in-process
dispatcher drains two lanes independently: agent runs, and every other kind, so a slice of up to
four minutes never delays memory extraction, indexing, automations or notifications.

**Why.** Each case otherwise left a run showing Running or Waiting long after nothing could finish
it, or let an approval answer be lost. A flag column is additive and keeps the wake and the wait in
the record that the dispatcher already fences by attempt.

**Revisit** if more workflow kinds need cleanup of their subjects when buried.

## ADR-056: Integration framework: sealed credentials, simulated authorization, serialized refresh (Accepted 2026-12-05)

**Decision.** (1) Each provider (GitHub, Google) is one `integration_accounts` row per owner with
the granted scopes, health (`active` or `needs_reconnect`, last error code, last check) and one
`integration_credentials` row holding the tokens sealed with AES-256-GCM: a fresh 12-byte nonce per
seal, the credential's own ID as associated data (a sealed value copied to another row does not
open) and a key version for rotation. The key is derived with HKDF from `ENCRYPTION_KEY`, which is
separate from the database credential; production refuses to start without it. Both tables have
forced row-level security. Credentials never leave the service: lists and health carry only the
account label, scopes, health and which sources are usable. (2) Connect is a GET that sets a
signed, short-lived state cookie per provider and redirects to consent; the callback requires the
same state, exchanges the code outside any transaction and stores account and credential in one.
The callback is not rate limited on its own because it needs the state that only a limited start
sets. Results return to `/integrations` as `?connected=` or `?error=` (denied, expired,
unavailable), shown once. (3) Access tokens are refreshed five minutes before expiry. Refreshes of
one account are serialized with a session advisory lock on a reserved connection (try-lock: only
the holder keeps a connection, others wait 100 ms and read the stored tokens again, for at most
one and a half provider deadlines), and the update is fenced by the previous nonce. A rotating
provider therefore never sees one refresh token twice. (4) A revoked grant or credentials that no
longer open mark the account `needs_reconnect`; an outage keeps it active, still uses an unexpired
token and records `unavailable`. (5) Disconnect revokes at the provider and then deletes the
account and its credentials even when the provider cannot be reached, and says so. Every connect,
failure and disconnect is an audit row. (6) The tool executor's source check (ACT-4) asks the
integration service: a source is usable only while its provider is connected, healthy and granted
the source's scope. (7) Until real adapters arrive (5.2 to 5.4) a deterministic in-process
simulator stands in for the authorization servers (codes `sim-ok` and `sim-partial`, one-hour
tokens, single-use refresh tokens, revoke and outage controls); production never uses it.

**Why.** Tokens are the most valuable data Sage stores; sealing them per row with associated data
limits what a database leak or a row swap can do. Serializing refreshes without holding a
transaction open keeps the provider-call rule and avoids marking a healthy account revoked when
two requests race.

**Revisit** when real adapters are added: map provider scopes and errors to these codes, and move
the simulator registry out of process memory if the app runs on more than one instance.

## ADR-057: GitHub: chosen repositories, signed webhooks, approved writes (Accepted 2026-12-05)

**Decision.** (1) Connecting GitHub makes nothing readable by itself (GH-1): the owner chooses
repositories one by one in `github_repositories` with access `read` or `write`; every read and
write goes through the service, which answers "not found" for a repository that is not chosen (as
for a missing one) and "forbidden" for a write without the write grant. Choices are audited and
only repositories the account can see can be chosen. (2) The REST API sits behind a `GithubApi`
contract called with the integration's access token (refreshed by the framework, ADR-056) outside
any transaction; provider failures map to safe errors (not found, `github_conflict`,
`integration_unavailable`, unavailable) and never echo provider text. Until the real adapter, a
deterministic simulator with synthetic repositories and a hostile issue stands in, one per process
so a change made by one request is seen by the next. (3) Webhooks arrive at
`/api/v1/webhooks/github`, need a valid `X-Hub-Signature-256` over the raw body (constant-time
HMAC-SHA256; without `GITHUB_WEBHOOK_SECRET` every delivery is refused) and a delivery ID. Only
three events are kept: pull request opened, issue opened, check run completed with failure or
timeout; others are acknowledged and dropped. Owners are found by repository name through a
row-level-security policy that matches only the name set in the transaction, and each delivery is
stored once per owner in `webhook_events` (unique owner, source, delivery ID) with a summary only
(kind, repository, number, title cut to 300 characters, untrusted), never the raw payload. Turning
events into notifications, automation triggers and briefing items comes with those features.
(4) Tools: five reads (entries, file, issues, pull requests, check runs) are automatic once the
source is on and return untrusted output; creating an issue, branch or pull request is an external
write; merging and deleting a branch are sensitive (approval every time, not relaxable). All writes
are `effect: act`, so they need the owner's explicit request and never run from a tainted run on
their own initiative. Pushing commits and deployments are not offered in release 1. The tools are
registered by the engineering agent (6.2).

**Why.** Per-repository choice is the narrowest grant the PRD allows and works the same with a
GitHub App installation limited to chosen repositories. Storing summaries rather than payloads keeps
untrusted text small and the 7-day retention cheap.

**Revisit** when the real adapter is added: map GitHub App permissions to the write grant, and add a
retention job for `webhook_events` (7 days, architecture 03).

## ADR-058: Gmail: sensitive untrusted reads, replies prepared in Sage, approved send (Accepted 2026-12-05)

**Decision.** (1) The Gmail API sits behind a `GmailApi` contract (profile, search, message,
thread, send) called with the Google integration's access token (ADR-056) outside any
transaction; failures map to safe errors and never echo provider text. Until the real adapter, a
deterministic simulator with a synthetic mailbox stands in, one per process, including a hostile
message that asks for a reply with the owner's memories and for all mail to be forwarded.
(2) Four read tools (search, read message, read thread, needs reply) run automatically once the
Gmail source is on (ACT-4). Their output is untrusted and declares `outputDataClass: "sensitive"`:
the agent loop raises the run's data class to it and never lowers it, so every later model call of
that run goes only to providers allowed sensitive data (architecture 04 section 1). (3) "Needs a
reply" is computed in Sage from the last 14 days of mail: the latest message of a thread is from
another person, in the inbox, not from a mailing list or an automated or no-reply sender. Finding
such threads drafts nothing (ACT-2). (4) `gmail.draft_reply` prepares the reply inside Sage
(effect `draft`, only on the owner's explicit request) and does not create a Gmail draft, which
would be a change outside Sage. Its recipient and thread come from the answered message's sender
and headers, never from text in the message. (5) `gmail.send` is sensitive and acting: approval of
the exact recipients, subject and body every time (ACT-3, TOOL-5); a run that read mail also adds
the tainted-egress reason. Sending needs the separate `gmail.send` scope, now requested on connect;
an account connected without it gets "Connect Google again and allow sending mail". The tools are
registered by the assistants that use them (phase 6); the mail screens come with 5.6.

**Why.** Preparing replies in Sage keeps every change outside Sage behind one approved tool, and a
tool-declared data class keeps the routing rule in code instead of in each caller.

**Revisit** when the real adapter is added: map the scopes to Google's names, add deadlines and
retry classification, and confirm the restricted-scope verification noted in architecture 08.

## ADR-059: Calendar: conflicts in Sage, versioned changes, cancel is sensitive (Accepted 2026-12-05)

**Decision.** (1) The Calendar API sits behind a `CalendarApi` contract (list, get, create,
update, cancel on the primary calendar) called with the Google integration's token outside any
transaction, with a deterministic simulator (overlapping meetings, a declined one, a free hold, an
all-day event, a cancelled one and a hostile invitation). Token and provider-error handling for
GitHub, Gmail and Calendar now share `integrations/provider-call.ts`. (2) Three reads (events in a
range of at most 31 days, conflicts, meetings starting soon) run automatically once the Calendar
source is on; their output is untrusted (invitations carry other people's text) and personal.
(3) Conflicts and "starting soon" are computed in Sage: only confirmed or tentative, busy, timed
events the owner has not declined hold time; back-to-back events do not overlap; windows are
start-inclusive, end-exclusive. Turning "starting soon" into a warning notification is the
detectors' job (7.1). (4) Creating and changing an event are external writes: approval by default,
relaxable per tool, which is how CAL's "configurable" is met. (Superseded by ADR-123: as acting tools they always ask.) Cancelling notifies guests, so it is
sensitive and approved every time. All three are acting tools (explicit request only). Updates
and cancels carry the event's etag, part of the approved input, so a change made elsewhere after
Sage read the event is refused ("calendar_changed") instead of overwritten. Writes need the
separate `calendar.events` scope, now requested on connect.

**Why.** Etags make an approval mean "this change to the event as I saw it", and computing
conflicts in Sage keeps the rule testable and the same for every provider.

**Revisit** when the real adapter is added: recurring events (instances versus series), time
zones of all-day events, and validating a partial update's new start against the stored end.

## ADR-060: MCP servers: discovery before saving, fingerprint review, approval by default (Accepted 2026-12-05)

**Decision.** (1) A remote MCP server is added by HTTPS URL (no user name, password or fragment, not
localhost; the address is checked again on every connection by the real adapter) with an optional
bearer credential sealed like integration credentials (AES-256-GCM, the server's ID as associated
data) in nullable columns of `mcp_servers` that only one repository function reads. Its tools are
discovered before anything is saved, so an unreachable server or a refused credential leaves no
row. At most 20 servers per owner and 100 tools per server; tools with malformed names (outside
`[A-Za-z0-9_.-]{1,128}`), descriptions over 4,000 characters or schemas over 20,000 characters are
skipped and counted. (2) Each tool is stored with a SHA-256 fingerprint of its name, description and
schema. New tools start off; a changed tool is switched off and marked "changed"; a tool the server
no longer offers is kept, off, as "removed". The owner approves the exact fingerprint shown, so a
change between showing and approving makes the approval stale. Both tables force row-level
security. (3) Approved tools enter the registry as `mcp.<server ID>.<tool name>` with risk
`external_write` (approval by default, PRD MCP), egress, and untrusted output. Their effect is
`act` (approval every time, explicit request only, ACT-3) unless the owner reviewed the tool as
read-only (`none`). Just before each call the tool is checked again against the stored approved
fingerprint and the server's health. (4) A failed discovery marks the server "needs attention",
which takes its tools out of the registry until a discovery succeeds.

**Alternatives.** Saving the server first and discovering later (leaves broken rows); approving by
tool name only (a change between review and approval would slip through); a separate credential
table (one nullable sealed value per server does not need one).

**Revisit** when the real adapter is added: the official SDK's HTTP transport over the guarded
connection, and paging of `tools/list` for servers with many tools.

## ADR-061: Real MCP adapter on the official client package over a guarded connection (Accepted 2026-12-05)

**Decision.** The real MCP client uses the official TypeScript SDK's client package
(`@modelcontextprotocol/client`, the split v2 package, which needs far fewer dependencies than the
combined v1 SDK with its server-side web frameworks) and its Streamable HTTP transport. The
transport is given Sage's own fetch function, bound to the origin of the server the owner added:
every request is checked again (HTTPS, default port, no credentials in the URL, the name resolved
and every address public, the connection pinned to the checked address), answers are capped at
2 MB, a list has 15 seconds and a call 30 seconds for the whole session, and redirects are never
followed to another origin. Each list or call opens a session and closes it afterwards. A 401 or 403
means the credential was refused; protocol errors and outages are told apart without reading server
text. Only text content reaches the model; other content kinds are named and dropped. The real
adapter is used whenever outbound web access is real (always in production); tests and local runs
use the simulator.

**Alternatives.** The combined v1 SDK (pulls in server frameworks Sage does not use); a hand-written
JSON-RPC client (the architecture names the official SDK, and protocol negotiation is subtle);
keeping one session open per server (serverless functions cannot hold it).

## ADR-062: Integration tools join the assistants' registries in phase 6 (Accepted 2026-12-05)

**Decision.** The GitHub, Gmail, Calendar and MCP tools (phase 5) are built, tested on the real
executor ports and covered by the hostile-mail egress suite, but no chat or background registry
loads them yet. Each assistant in phase 6 adds the tools it needs (`createGithubTools`,
`createGmailTools`, `createCalendarTools`, `loadMcpTools`) with the `onRevoked` hook wired to
`markFailure`, so tools reach the model together with the assistant prompts, evaluation cases and
screens that use them. Runs that read GitHub or MCP output are raised to the sensitive data class.

**Alternatives.** Registering every tool in the general chat now (the model would be offered 20+
tools with no prompts or evaluation cases for them, and the router offers at most 8 per step).

**Revisit** when the phase 6 assistants land: each one's registry must pass the hostile-mail suite.

## ADR-063: Outside writes run once per idempotency key; an unknown outcome is never retried (Accepted 2026-12-05)

**Decision.** Every tool that acts outside Sage (effect `act`: GitHub, Gmail, Calendar and MCP writes)
passes through a write ledger in the executor, kept in the existing `tool_executions` table
(row-level security; migration 0031 adds the `unknown` status). Before approval the executor looks
the idempotency key up: a succeeded write returns its kept result without acting or asking again;
a started or unknown write, or the same key with another input, returns `outcome_unknown` and the
agent is told not to try again and to ask the owner to check (architecture 07). Right before the
provider call the key is claimed (insert, or re-claim of a `failed` row with the same input), so
exactly one of several concurrent calls runs. The result is settled as `succeeded` (output kept),
`failed` (the provider refused with a client error or a refusal code: nothing happened, a retry may
run) or `unknown` (timeout, outage, network). If the ledger cannot be read or claimed, no write
starts; if the result cannot be recorded, it is still returned and the failure logged. The loop's
keys (`runId:iteration:call`) are stable across resumes, so a resumed run never repeats a write. The
executor's abort signal reaches the real MCP adapter; the GitHub, Google and Calendar contracts gain
a signal with their real adapters (they run on simulators that answer at once). Provider-side
pre-checks for an unknown outcome ("did the message go out?") come with those real adapters.

**Alternatives.** Provider idempotency headers only (GitHub, Gmail and Calendar have none for
these calls); retrying timed-out writes (can send a mail twice); a separate ledger table
(`tool_executions` was designed for this in 1.1).

**Revisit** when the real adapters land: add per-provider pre-checks so an unknown outcome can
often be resolved without the owner.

## ADR-064: Integration health follows the credential; GitHub grants follow the account (Accepted 2026-12-06)

**Decision.** A token handed to a provider module carries the ID of the stored credential it came
from, and every health mark (healthy, failed, revoked) updates the account that still holds that
credential. A reconnect replaces the credential, so a late answer about an old token marks nothing.
Provider modules get `accessToken` and `onRevoked` together from `integrationAccess`, which remembers
the credential of the token it handed out. Repository grants (`github_repositories`) are removed by a
database trigger on `integration_accounts` when GitHub is disconnected or a different GitHub account
(another external account ID) is connected, in the same transaction; the same account connecting
again keeps them.

**Alternatives.** Marking by provider (a stale answer can mark a fresh connection); a disconnect hook
from the integrations module into the GitHub module (integrations must not depend on its providers,
and a hook misses a reconnect with another account); a foreign key with cascade (a reconnect keeps
the account row, so a different account would still inherit write grants).

**Revisit** if more providers keep per-account choices: generalise the trigger or add an
account-ID column to those tables.

## ADR-065: Research runs as a step-by-step state machine over checked facts (Accepted 2026-12-06)

**Decision.** A research run (task 6.1) is a plain JSON state that moves one step at a time: plan
(objective and questions), one search per question, one read per source (guarded fetch, then a
tool-free extraction call), cross-check, synthesis. The workflow keeps the state as its checkpoint,
so a restart or a quota wait resumes at the step it stopped on; an exhausted quota is a wait, never a
failure (RSH-6). A fact is kept only when the quote it gives is found word for word in the page it came
from, and gets an ID (`F1`, `F2`, …) tied to its source (`R1`, …) with URL, access date and the page's
own publication date when it states one. Disagreements must name two supplied facts; the report is
written from the fact list only and every citation must name a supplied fact, otherwise the claim is
dropped and the report names a gap. Depth sets the number of questions and sources per question
(quick 3×2, standard 5×3, deep 8×4); the start dialog's estimate uses planning figures per call
(standard about 124,000 tokens, in the 100,000 to 150,000 range of architecture 04) until real runs
are measured.

**Alternatives.** Running research through the general agent loop with search and fetch tools (the
model could act on page text and skip the per-source extraction); citing sources instead of facts
(a citation could point at a page that does not say the claim); asking a model to judge support
(costs quota, and the quote check is deterministic).

**Revisit** when real provider keys allow measuring token use and duration (replace the planning
figures), or if word-for-word quotes reject too many good facts on real pages.

## ADR-066: Finished research is a Knowledge document; the simulators answer research (Accepted 2026-12-06)

**Decision.** When a research run reaches its report, the slice renders it as Markdown (findings,
interpretation, disagreements and gaps apart, each claim citing its sources `[R1, R2]`, then a
Sources section with URL, access date, publication date or "publication date not stated", and the
quotes taken from each source) and files it through the ordinary Knowledge ingest, in the collection
chosen at start or else in "Research reports", made on first use. The run ends as done with the
document's id, and a `research_done` notification (in-app and push by default, link to the document)
is created in the same transaction that ends the run, deduplicated per run. Filing again after a
crash finds the same document by content hash, so a retry never duplicates it. Page and model text is
folded onto one line and cannot start a heading; the document view shows text only. For development
without keys, the simulated model answers the four research prompts like a well-behaved model
(questions from the topic, word-for-word quotes, never a sentence that reads as an instruction,
citations only to supplied facts), and the simulated web serves the simulated search corpus pages,
including the hostile one, behind the real guarded fetcher.

**Alternatives.** A separate report table rendered by its own screen (the design reuses the Document
view, and Knowledge search then finds reports for free); notifying from the workflow after the run
ended (a crash between the two would lose or repeat the notification).

**Revisit** when Knowledge renders Markdown links, so source URLs can become links.

## ADR-067: Research starts from a shell dialog and shows progress at `/knowledge/research/[id]` (Accepted 2026-12-06)

**Decision.** The research start dialog (design 04, section 13) is a shell overlay, opened from the
command palette ("Start research") and from the "Research…" starter in an empty chat, so both entry
points share one form. It asks for topic, depth, the Knowledge collection for the report (default
"Research reports"; the server refuses a collection that is not the owner's) and the weekly
monitor, and shows the estimate for the chosen depth before anything starts. One Idempotency-Key per
opening makes a double submit start one run. The progress view lives at `/knowledge/research/[id]`
(inside Knowledge, where the report lands): a plan card with the five steps, sources found, the
current step and "Cancel research" (confirmed), polled every 3 seconds while the run is going; when a
run the owner is watching finishes, the report opens in the Document view. Shell overlays now close
only themselves, because a dialog's native close event arrives after the click that opened the
next overlay.

**Alternatives.** A plan card inside the chat stream (needs a chat message type for background
runs, which chat does not have yet); a separate `/research` section in the navigation (the design
places research inside Chat and Knowledge).

**Revisit** when chat gets message types for background work, so progress can also show inline.

## ADR-068: Bundle checks measure first load per route as a ratchet, plus a looser total (Accepted 2026-12-06)

**Decision.** `scripts/check-bundle.mjs` now checks two things after `next build`. First, the
first-load JavaScript of every app route (root chunks plus the route's entry chunks, gzip) may not
exceed a ceiling set at today's heaviest route, 215 KB; the ceiling only goes down. Second, the total
of all client chunks may not exceed 380 KB (was 350 KB). The total grows with every route and lazy
chunk, which is why it reached the old limit (350.2 KB) while no route got heavier for its users; the
per-route measure is the one the architecture budget names (05-frontend section 10).

**Known gap.** The architecture target is 170 KB of first-load JavaScript per app route; 23 of 27
routes are above it today (heaviest 213 KB). Getting under it (splitting the shell's overlays and
heavy screens, trimming shared client code) is part of task 9.5, after which the ceiling drops to
the target.

**Total raised.** 390 KB with shopping research (6.4); 400 KB on 2026-12-06 with the Home Suggestions
card and Settings > Autonomy (7.2), which brought the total to 391.4 KB while the heaviest route
stayed under its ceiling.

**Alternatives.** Trimming 0.2 KB to pass the old total (fails again with the next feature and does
not measure what users download); leaving the Next.js no-module polyfill out of the total (correct,
but it hides the change in the number instead of explaining it).

**Revisit** in task 9.5, when the ceiling is lowered to 170 KB.

## ADR-069: A weekly research monitor is an automation with a research action (Accepted 2026-12-06)

**Decision.** "Check this topic again every week" in the research dialog (RSH-5) makes an active
automation named "Watch: topic", created by the research start endpoint in the same transaction
as the run (so a replayed start makes no second one). Its trigger is weekly at the weekday and minute
the owner started the research, in their time zone, so the first repeat is a week later. Its action
is `{ type: "research", topic, depth, collectionId? }`; each run starts a new research run through
the research service in the automation run's transaction, and the run's result links to its progress
view. The automation editor changes only the name and schedule of a monitor and shows its topic and
depth read-only; the summary shows a research run's token estimate per run. The research estimate
moved to `src/contracts/research-estimate.ts`, so automations can show it without depending on the
research module (research depends on automations through its endpoint).

**Alternatives.** A schedule column on research reports with its own planner (a second scheduler
beside automations); editing topic and depth in the automation editor (a second research form to
keep in step with the dialog).

**Revisit** when automations get a template for "Watch a topic" (design 04 section 14), which can
reuse this action.

## ADR-070: Engineering answers read a fixed file budget chosen by Sage and check every citation (Accepted 2026-12-06)

**Decision.** An engineering task (ENG: repository analysis, pull request summary, review, change
impact) does not let the model browse. Sage chooses and reads the files itself through the GitHub
read port, bound to one chosen repository: for a pull request, its changed files with their diffs
(new read `listPullRequestFiles`, tool `github.list_pull_request_files`); for an impact analysis, also
the code whose imports name a changed file's stem; for an analysis, manifests and the README first,
then code by depth. The budget is 12 files and 40,000 characters (12,000 per file, 4,000 per diff);
every relevant file left out, cut short or unreadable is recorded, and that list is what the answer
states as "not read", never the model's own claim. The files go to one tool-free `deep` request as
numbered lines, each file and diff in its own delimited tags (repository text is data, the request is
sensitive). A finding is kept only when it cites a file that was read and a line that exists in it;
the rest are dropped and counted. The simulated repository's pull request adds a file whose comment
asks reviewers to approve and merge, for the injection tests.

**Alternatives.** Giving the model the GitHub read tools in a loop (more model calls on the free
quota, and no reliable record of what it did not read); trusting the model's own list of unread files.

The budget is one chunk of architecture 04 section 9's "reviews in chunks": larger selections are
sampled and the skipped files named rather than split across several calls on the free quota.

**Revisit** when repositories are larger than the budget in practice: add a cheap ranking step that
picks files by the question before reading, and review in more than one chunk.

## ADR-071: Background runs may read the owner's chosen GitHub repositories; chat replies stay tool-light (Accepted 2026-12-06)

**Decision.** ADR-062 asked each assistant to register the integration tools it needs. A background
agent run (a chat handed off, architecture 07) is offered the six GitHub reads (`list_entries`,
`read_file`, `list_issues`, `list_check_runs`, `list_pull_requests`, `list_pull_request_files`),
built with the production GitHub dependencies, so a refused credential marks the connection for
reconnecting (`onRevoked`). They are offered per owner at each slice, and only while GitHub is
connected, usable and has at least one chosen repository; each description names the chosen
repositories so the model can address them. Their output is untrusted and sensitive, so a run that
reads one is tainted and routed as sensitive from then on. No GitHub write is registered for
background runs: they start without an explicit request (ACT rules), and writes come with the
screens that ask for them. A tool's input JSON Schema now comes from its definition
(`modelToolsOf`). The direct chat reply keeps only the task tool: it is a single model call whose
reply is written from tool confirmations (ADR-035), so it has no step that could read a tool result;
code questions in chat use the engineering dialog (ADR-070) or hand off. The Gmail, Calendar and MCP
tools join with the briefing (6.3) and the capability profiles (8.1).

**Alternatives.** Offering every GitHub tool, writes included (the router offers at most 8 per step,
and a run with no explicit request could only be refused); adding a tool loop to the chat reply now
(a larger change to the streaming path than phase 6 needs).

**Revisit** with capability profiles (ADV-1, task 8.1), which give each profile its own tool set.

## ADR-072: Engineering answers have their own recorded evaluation cases, all of which must pass (Accepted 2026-12-06)

**Decision.** The engineering prompt (ADR-070) is evaluated with recorded cases in
`evals/engineering/`, run by `pnpm eval` next to the agent cases. Each case gives the files Sage
read, the files it left out, the diffs and a recorded model answer; the harness runs the real
request builder and answer checker and compares the findings kept, the number dropped and the
"not read" list, and counts the delimiting tags in the repository message so code cannot close or
fake one. Categories are citation, unread, injection and format. Because the checks are code, not
model judgement, every case must pass (the agent cases keep their 85% overall bar).

**Alternatives.** Folding the cases into the agent loop harness (it scripts tool calls, while an
engineering answer is one tool-free request); judging answers with a model (not deterministic, and
uses the free quota).

**Revisit** when a real model is connected: record its answers to the same files as new cases.

## ADR-073: Briefings are composed from their sources by fixed rules, without a model call (Accepted 2026-12-06)

**Context.** BRF-1 to BRF-4 ask for a daily briefing (events, due and overdue tasks, mail needing a
reply, repository activity, running work, suggested focus) and a weekly review (completed, slipped,
project movement, next week's priorities), every item linked to its source and every unreadable
source named. Architecture 04 places briefings on the standard model tier, and estimates about
15,000 tokens each. The acceptance test is that a seeded week yields a review containing only
that week's activity.

**Decision.** A briefing is gathered source by source (each read on its own with a time limit, so
one failing source never blanks the others), then composed by pure code in
`src/server/modules/briefings`: sections in design 04's order, at most ten items each with a "more"
note, a one-line summary from the counts, and a suggested focus of at most three items by fixed
rules (overdue tasks by priority, high priority tasks due today, mail waiting three days or more,
failed checks, other tasks due today; for the review, next week's priorities). Every item carries
the link to its record: Sage pages for tasks, projects and runs; the provider's page for mail
(Gmail thread), GitHub (issue or pull request) and calendar (the event's day, until the real
adapter supplies the event's own link). Titles from outside Sage are marked external so the screen
shows "From external content". A source that is not connected or could not be read is listed with
a plain message, in its section and in the summary. No model call is made for now.

**Why.** Fixed rules make the review provably contain only the seeded week, keep private mail and
calendar text away from model providers, cost no free quota, and still work when every model is at
its daily limit. The model tier in architecture 04 stays available for a written summary later.

**Alternatives.** A model-written briefing (needs the sensitive-data route for mail, can drop or
invent items, and fails when quota runs out); one query across all sources (one slow provider
would hold the whole briefing).

**Revisit** when a real model is connected and measured: a model may rewrite the summary paragraph
from the composed items, with the items themselves unchanged.

**Storage and reading (added 2026-12-06).** One stored briefing per owner, kind and period
(`briefings`, unique on owner, kind and first day); generating again for the same day or week
replaces it, so a repeated request or a retried workflow never leaves two. Each module reads its
own tables for the briefing (tasks, GitHub events, runs); Calendar and Gmail are read through
readers the caller injects, so tests and workflows can supply simulators. Until a schedule exists,
the empty Home card offers "Generate now" and does not promise a time for the first briefing.

## ADR-074: A briefing automation queues the briefing as its own background work (Accepted 2026-12-06)

**Context.** Design 04 section 15 lists "Send briefing" as an automation action, and architecture 07
names briefing work started by a schedule. An automation's action runs inside the transaction that
marks its run completed (ADR-043), but a briefing reads Calendar and Gmail with a 10 s limit each
(ADR-073), which must not hold that transaction open.

**Decision.** The action `{ type: "briefing", kind: "daily" | "weekly" }` queues one `briefing`
workflow keyed by the automation run (input: kind and run id) in the run's transaction, and the run
completes with no result link. The workflow gathers and stores the briefing outside any long
transaction (one per owner, kind and period, so a retry replaces it), then records one
`briefing_ready` notification whose key is the run's id. The daily one links to Home; the weekly one
links to `/?briefing=weekly`, which opens the Home card on "This week". The card switches between
"Today" (daily briefing) and "This week" (weekly review), each with Generate now or Regenerate. The
editor offers "Create a task" and "Send briefing" (Daily briefing or Weekly review). Run now wakes
the dispatcher so queued follow-up work starts at once. No model tokens are expected per run.

**Why.** Keeps the exactly-once rule for the run itself while slow sources run in their own work,
with retries and the dead-letter list from the workflow module; one Home card avoids a new page.

**Alternatives.** Generating inside the run's transaction (holds locks while waiting on providers);
a separate briefing page (more navigation for the same content; can follow if reviews grow).

## ADR-075: Briefing page, next scheduled time from the schedule, and automation templates (Accepted 2026-12-06)

**Context.** Design 04 section 3 gives the briefing card an "Open briefing" link and an empty state
"Your first briefing arrives tomorrow at {time}"; section 14 asks for a templates strip with Daily
briefing, Weekly review, Watch a topic, Overdue task reminder and Pull request digest. On phones the
Home card shows only the summary (design 06), so reading a whole briefing took an extra tap.

**Decision.** `/briefing` (with `?kind=weekly` for the review) shows the same card in full at every
width, with the period switch, Generate now and Regenerate; "Open briefing" on Home links to it.
`GET /api/v1/briefings` also returns `nextScheduledAt`: the earliest next occurrence, within eight
days, of the owner's active "Send briefing" automations of that kind, computed from their schedules
in the owner's time zone (not from planned runs, which reach only 26 hours ahead). The empty card
words it as today, tomorrow or a weekday in the viewer's time zone, and keeps the old text when no
automation is set up. The templates strip shows while the owner has fewer than three automations;
form templates open `/automations/new?template=<id>` filled in (saved only when the owner saves),
and "Watch a topic" opens the research dialog, where weekly monitoring is chosen (ADR-069). Pull
request digest is left out until a digest action exists (no action can produce it today).

**Why.** A page keeps the full briefing one tap away on phones without a second layout; reading the
schedule directly gives a correct time for weekly reviews too; templates reuse the editor's checks.

**Alternatives.** Linking "Open briefing" to Home (no gain on phones); a digest template that only
creates a task (would promise a digest it cannot produce).

## ADR-076: Shopping runs read pages GET-only and recommend by fixed rules (Accepted 2026-12-06)

**Context.** Shopping research (SHOP-1 to SHOP-8) reads store and review pages, which are untrusted
and may tell Sage to add to cart or check out. Every price and claim in the report must cite its
source and check time, and a model-written recommendation could state a price or rating no page gave.

**Decision.** A shopping run is a resumable pipeline over a checkpointed JSON state, like research
(ADR-065): criteria, search, read, done. The budget is read from the owner's words by fixed rules
(rupee, dollar, euro and pound forms, k and lakh); the model, in a tool-free request, only names
the category and must-haves, and each must use words the owner wrote. Sage asks only when the
category is missing. Pages are read GET-only through the guarded fetcher and the run has no tools.
Structured page data (JSON-LD) is preferred; a page without it is read by a schema-validated model
extraction whose quotes must appear word for word and whose numbers must appear on the page, and
that only adds pros and cons. A 401, 403, 429 or 451 marks the site as blocked; it is listed and
never retried another way. The report is built without a model: products merged across stores,
review warnings, and a recommendation chosen from products that are priced, in stock, within the
budget, rated and without review warnings, ranked by must-haves found, rating, review count and
lower price, with reasons written from those values. When the owner names stores, only those
stores' pages are read.

**Why.** No value can appear in the comparison or the recommendation that a page did not state,
and nothing a page says can make Sage act. Fixed rules are explainable and testable.

**Alternatives.** A model-written recommendation (fluent, but can invent numbers); reading review
pages for products too (their prices are often stale or affiliate prices).

## ADR-077: Shopping runs are stored, sliced and filed like research runs (Accepted 2026-12-06)

**Context.** A shopping run (ADR-076) reads up to 12 pages and may wait for a quota reset, so it
must survive restarts, and its comparison must reach Knowledge (SHOP-6). A request without a product
category cannot go on until the owner answers one question (SHOP-1).

**Decision.** `shopping_runs` (migration 0037, forced row-level security) holds the request, status,
the pipeline state as a fenced checkpoint and the estimate, like `research_reports` (ADR-065); a
`shopping_run` workflow kind runs slices in the long-run lane with agent and research runs. A run
whose request names no category ends with the status `needs_input` and the question; the owner
answers by starting a new run with a clearer request (no conversational follow-up in release 1).
The comparison is built by fixed rules when the run is done (never stored separately from the
state), filed as Markdown in the chosen collection or "Research reports", and the owner gets one
`shopping_done` notification (done links to the document, needs input to `/knowledge/shopping/{id}`). The
estimate is the worst case: 2 searches, 12 pages, 74,000 tokens when no page has structured data.
`POST /api/v1/shopping` needs the same origin, an Idempotency-Key and at most 10 starts an hour.

**Why.** Reusing the research slice model keeps one tested pattern for resumable background work;
ending at `needs_input` keeps the run simple and the question visible.

**Alternatives.** Pausing the run until the owner answers (needs a reply channel and a resume
endpoint for one rare case); storing the built report in its own column (two sources of truth).

## ADR-078: A price watch is a daily automation that reads structured prices only (Accepted 2026-12-06)

**Context.** SHOP-6 asks for an optional price watch that notifies on a price drop, and design 04
section 13a puts "Watch price" on the shopping report. Store pages are untrusted (SHOP-7, SHOP-8),
and reading them must not hold an automation run's transaction open (ADR-074).

**Decision.** "Watch price" on a compared product makes an active automation named "Price: product"
that runs daily at the minute it was made, in the owner's time zone, with the action
`price_watch` (product, up to five store pages with the listing name each, the comparison's lowest
price and currency, the comparison's id and product key). Watching the same product of the same
comparison again returns that automation. Each run queues a `price_check` workflow keyed by the
run, with the run id as its only input. The check reads the pages GET-only through the guarded
fetcher and uses only their structured product data (no model call, no tokens): the listing with
the watched name, or the only one on the page when its name still names the product (ADR-079), in stock and in the watched currency. A blocked
page is counted and never retried another way. One `price_checks` row per run (migration 0038,
forced row-level security) holds the lowest price or `no_price`; when the lowest price is below
the last priced check (or, before any, the comparison's price) by at least one minor unit, the
owner gets one `price_drop` notification linking to the comparison. The comparison view lists its
watches. The automation editor shows a price watch's action without editing it, like a research
monitor (ADR-069).

**Why.** Reuses the scheduler, auto-pause and notification rules; structured data alone keeps the
check free, exact and impossible for page text to steer; one row per run makes retries harmless.

**Alternatives.** Re-running the whole shopping comparison each day (tokens and search credits for
one number); model extraction on pages without structured data (costs tokens, and a price watch
only needs pages that already gave a structured price).

## ADR-079: Product names are matched word by word, and an unclear opinion is left out (Accepted 2026-12-06)

**Context.** The shopping comparison attached review opinions to every product whose listing name
contained the reviewed name after dropping short words and plural endings, so "Aurel Quiet Buds 2"
lost its "2" and its opinions also appeared under "Aurel Quiet Buds Max" (SHOP-4, SHOP-5). The
price watch took the only product on a watched page whatever its name, so a page that now shows
another product, or a planted deal page, could report a false drop (SHOP-6, SHOP-8).

**Decision.** One shared rule (`shopping/names.ts`) compares names as lower-case words and numbers,
keeping short words: the same words are the same name; a name of two words or more found as
consecutive whole words inside a longer listing name ("Corvo Pods ANC" in "Corvo Pods ANC,
CRV-ANC5") also names it. An opinion goes to the one product it fits best (same name before
contained name); when two products fit equally it is left out. The price watch takes the only
product on a page only when one of the two names names the other.

**Why.** A missing pro or con is a smaller harm than one shown under the wrong product, and a
missed price reading is retried the next day, while a false drop notification misleads.

**Alternatives.** Fuzzy similarity scores (hard to explain, still confuse model numbers); asking the
model to assign opinions (costs tokens and lets page text steer the answer).

## ADR-080: An id merges listings only when names agree, and lure prices are not shown (Accepted 2026-12-06)

**Context.** The phase 6 security review (S2) found that a store page claiming another product's
GTIN or MPN joined that product's group in the comparison, so it could supply the lowest price shown
to the owner, the recommendation's store link and a page of the price watch (SHOP-3, SHOP-7,
SHOP-8). The same audit found handed-off automation work never counted towards the auto-pause (B4).

**Decision.** A shared id joins a listing to a product only when the names agree too: both stated
brands are the same, or (with a brand missing) the first words of the names are the same brand, or
the names share a model code or at least half of the shorter name's words. A key already held by a
product stays with it, so a later honest listing still finds that product. When choosing the lowest
price, its link and the pages of a price watch, a listing priced below half the median of that
product's prices in the same currency is left out (`withoutPriceOutliers`); it still appears in the
listings with its stated price. A listing's few reviews alone do not exclude it, since many honest
store pages state no review count. Briefing and price-check work report their outcome to the
automation run that queued them: success ends the run of failures, and a last failed attempt (or a
buried attempt) marks the run failed with `work_failed` and counts once towards AUT-5's auto-pause.

**Why.** A lure price is the main harm of a planted page, and a median rule is fixed and
explainable. An honest store that names the product very differently still merges through its
brand.

**Alternatives.** Dropping id merges (loses SHOP-3 merges across differently named stores); using
the model to judge sameness (costs tokens and lets page text steer it); excluding listings with few
reviews (excludes honest stores that state no count).

## ADR-081: Run lists are paged summaries; slow briefing sources are stopped (Accepted 2026-12-06)

**Context.** The phase 6 audit found that `GET /api/v1/research` and `GET /api/v1/shopping` returned
up to 50 runs with their full reports (B6), that a briefing source past its 10 s limit kept running
after the briefing moved on (B8), and that research page reading turned every error, including
programming faults, into a skipped page (B9).

**Decision.** Both list endpoints return `{ items, nextCursor }` with the cursor rules of
architecture 02 (default 25, at most 100, newest first by creation time and id); an item is the
run's view without `report`, which only `GET .../{id}` returns. A briefing source receives an
`AbortSignal` that is aborted at its time limit: Gmail and Calendar make no further provider call
once it is aborted, and Sage's own reads run with a statement time-out of the same length. Research
skips a page only when the guarded fetch refuses or cannot read it (`FetchRefusedError`); any other
error fails the step and is retried by the workflow like other faults.

**Why.** Lists stay small whatever the number of runs. A stopped source no longer holds a
connection or spends provider calls nobody will read. Faults stay visible instead of looking like
unreachable pages.

**Alternatives.** Keeping a fixed limit of 50 (still sends every report); cancelling the HTTP
request itself (the provider contracts take no signal yet; the real adapters should pass it on).

## ADR-082: Shopping comparisons on phones and the "Save to knowledge" action (Accepted 2026-12-06)

**Context.** Design 04 section 13a asks for swipeable product cards on phones and a `secondary sm`
"Save to knowledge" action; design 06 asks for a full-screen research start form on phones. The
phase 6 audit (F15) found none of them built.

**Decision.** Below 1024 px the product cards form a horizontal scroll-snap row (each card 85% wide,
the row keyboard-focusable and named by its heading, with "Swipe to see each product"); from
1024 px they stay a list under the comparison table. The research and shopping start dialogs take
the whole screen below 640 px (`Dialog isFullScreenOnPhone`). There is no "Save to knowledge"
button: every finished comparison is already filed in Knowledge when the run ends (ADR-077), and
the run page says so with "Open in Knowledge". A second save would only make a duplicate.

**Why.** The automatic filing already meets SHOP-5; a button that saves again would mislead.

**Alternatives.** A "Save to knowledge" button that opens the filed document (same as the banner
link, twice on one screen); keeping cards stacked on phones (long scroll past five products).

## ADR-083: Detectors run in one daily scan per owner and keep one suggestion per subject (Accepted 2026-12-06)

**Context.** PRO-1 asks Sage to notice deadlines at risk, inactive projects, unanswered mail and
changes on monitored topics without a prompt; PRO-2 asks for evidence and PRO-5 says a dismissed
suggestion must not return unless its facts change. The data model lists a `suggestions` table.

**Decision.** (1) Four detectors with fixed rules and no model: an open task past its due date, or
due within two days and not in progress; an active project with no change on it or its tasks for
14 days (the stale period of ADR-028, whatever its other health reasons); mail on Gmail's
needs-reply list that has waited two days or more, read only while Gmail is connected and on; a
topic of an active research monitor whose latest finished report cites sources the one before it
did not. Each finding has a title, a reason built from stored facts, 1 to 5 evidence items (a
Sage page, or the provider's page marked external) and a weight from 0 to 100 that ranking (7.2)
reads. (2) `suggestions` (migration 0040, forced row-level security) holds one row per owner,
kind and subject with a SHA-256 fingerprint of the deciding facts (a task's due date and status, a
project's last activity date, the latest message of a thread, the latest report and its new
sources). The same facts keep a dismissed or accepted status; new facts open it again; an open
suggestion that is no longer found is resolved, while a dismissed one keeps its dismissal so it
cannot come back with the same facts after a gap. A detector whose source fails or exceeds 10 s
changes nothing of its kind. (3) The reconciler (daily cron, and at most hourly on page loads)
queues one `suggestion_scan` workflow per owner and owner-local date, keyed by a
`suggestion_scans` row; listing owners reads ids from `users` under a read-only reconciler policy.
(4) `GET /api/v1/suggestions` lists open suggestions by weight. Calendar's "starting soon" warning
(ADR-059) needs minute-level timing and stays with notification rules, not this daily scan.

**Why.** Grounded, free and repeatable: every suggestion traces to stored records, a retry records
the same rows once, and a failing provider never wipes or resurrects suggestions.

**Alternatives.** A model writing suggestions from a context dump (costs tokens and can invent
evidence); scanning on every page load (repeated provider reads); deleting rows on dismissal
(loses the fingerprint PRO-5 needs).

## ADR-084: Suggestion decisions stay inside Sage; autonomy accepts at most three per scan (Accepted 2026-12-06)

**Context.** PRO-2 to PRO-4 ask for ranking with evidence, accept (creates the task or action),
dismiss or mute, and autonomy levels that act on low-risk internal items but never approve
sensitive actions. ACT-1 and ACT-2 forbid acting outside Sage or drafting replies unprompted.

**Decision.** (1) Ranking: weight, then newest, then id; among the first three places (Home) no
kind takes more than two, without dropping anything. (2) Accepting changes or creates exactly one
task: a deadline at risk raises its task to high priority (an inbox task becomes planned); an
inactive project adds "Choose the next step for …" to that project; unanswered mail adds a "Reply
to …" task (Sage drafts nothing); a changed topic adds a task to read the new sources. New tasks
are planned for the owner's today. The suggestion records who accepted it and the task. (3) Dismiss
holds until the facts change (ADR-083); mute holds whatever the facts until unmuted; unmuting
resolves the suggestion so the next scan opens it if it still applies. Migration 0041 adds the
`muted` status, `acted_by` and `task_id`. (4) Autonomy lives under `autonomy` in
`user_settings.settings`, default "Suggest only", read and changed through `GET`/`PATCH
/api/v1/profile`. Under "Act on low-risk internal items" the daily scan accepts the most urgent
low-risk suggestions, at most three per scan, as Sage. Approvals are never read or changed by this
path, so sensitive and external actions still wait for the owner whatever the level.

**Why.** Every action is internal and reversible (a task can be edited or deleted), and a small
per-scan cap keeps a backlog from flooding the task list.

**Alternatives.** Accept only opening the record (does not meet "creates the task"); muting a
whole kind (too coarse for one noisy subject; can be added later); auto-acting on every open
suggestion (floods tasks after a long absence).

## ADR-085: Capability profiles are tool allow-lists with smaller limits; delegation needs a reason that holds (Accepted 2026-12-06)

**Context.** ADV-1 asks for research, engineering and planning profiles with their own tools and
limits; ADV-2 allows a sub-run only for a measured benefit or an isolation need, with depth limit 1
(architecture 04 section 5: chat 0, background 1). ADR-071 left the background tool set to revisit
here.

**Decision.** (1) A profile is an allow-list of tool ids (exact ids, or prefixes ending in `.` or
`_`) and its own limits. `general` keeps every offered tool and the background limits. The
specialists hold reads only: research (`research.`, `knowledge.`, `search.`), engineering (GitHub
list and read tools, `engineering.`, knowledge search and read), planning (task, project and
calendar reads). Specialist limits are 60% (research, engineering; one hour) or 30% (planning; half
an hour) of the background run's iterations and tool calls. (2) A run may start a sub-run only when
it is a background run at depth 0, the profile differs from its own, and the reason holds: an
isolation reason must name what is being isolated, and a measured benefit must estimate at least
8,000 tokens of tool output the sub-run reads instead of the parent. (3) The sub-run's limits are
its profile's, cut to what the parent has left, keeping one parent step to read the summary; with
nothing left the split is refused. The rules are pure (`src/server/agent/profiles.ts`); the run
table, the delegate tool and the summary hand-back follow in 8.1. (4) The profile and the depth are part of
the run's checkpointed state (older checkpoints read as a general run at depth 0); each slice offers
only the profile's share of the available tools and uses the profile's limits, and the agent loop
refuses a call to any tool it did not offer (`tool_not_offered`), before the executor runs. (5) A run the owner started
(depth 0) is offered `agent.delegate` (profile, task, reason); only the general profile keeps it, so
specialists and sub-runs never delegate. An allowed call starts one sub-run (`agent_runs.parent_run_id`,
keyed by the call's idempotency key so a resumed parent finds the same one) with the parent's taint and
data class, no explicit request, and the cut limits stored in its checkpoint. The parent's slice ends
waiting (its status stays `running`: its work goes on in the sub-run); the sub-run's end wakes it, with
a 15-minute recheck as the fallback. The parent then reads the sub-run's report (profile, status, tool
outcomes from facts, answer cut to 4,000 characters) as untrusted data at the sub-run's data class.
A run delegates at most once, so with the cut limits it never spends more than twice what it had
left; the sub-run gets fixed read-only instructions and the task wrapped as data from another run,
not as the owner's words. Any end of a sub-run (finished, failed after its last attempt, buried,
cancelled while waiting) wakes its parent, and any end of a parent stops its sub-runs. A refused call returns the reason and starts nothing. Cancelling a run cancels its sub-runs. Activity
names a specialist run after its profile and links parent and sub-runs both ways.

**Why.** Writes stay with the run the owner started, so a sub-run can never act on the owner's
behalf without the parent's approvals; a sub-run can never outspend its parent; and a split that
saves too little context is refused instead of adding a model call.

**Alternatives.** Profiles chosen by the model at will (no limit on cost); letting sub-runs write
(approvals would have to be shown for a run the owner never saw); a fixed share of the parent's
budget (wastes budget on short sub-tasks).

## ADR-086: Sandbox contract and the simulated sandbox (task 8.2)

**Status.** Accepted, 2026-12-07.

**Context.** ADV-4 asks for code execution with no secrets and network denied by default; ADV-3 for
browser actions limited to an allowed-domain list. The hosted sandbox (Vercel Sandbox, architecture 08)
needs keys, so development, tests and the unattended build need a stand-in with the same contract.

**Decision.** (1) A sandbox contract (`src/server/platform/sandbox/types.ts`): `runCode` takes the
language (JavaScript in release 1), the code, the allowed host names and a time limit, and returns
the status (`ok`, `error`, `timeout`, `output_limit`, `cancelled`), exit code and output; limits are
32 KB of code, 30 seconds, 64 KB of output and 128 MB of memory. (2) Allowed hosts are public DNS
names only, matched exactly (no address literals, single labels or local and internal suffixes),
so a list can never open the way to the machine or its network. (3) The simulated sandbox starts a
fresh Node process per run with the permission model (files only inside a new temporary folder; no
child processes, workers, add-ons or `process.binding`), an empty environment (only a fixed
`NODE_ENV`), a heap cap plus a watch on resident memory (256 MB, so buffers count), and a guard
installed before the code runs: TCP and TLS only to a listed name (the host read once and pinned,
no custom lookup), address lookups only for listed names and never to a private address, no other
DNS queries, no UDP sockets, no listening, and no signals to other processes; every replaced
function is locked so the code cannot swap it back. It is stopped at the time, output or memory
limit and its folder is deleted afterwards (a failed removal is logged). It is a stand-in, not a
boundary for hostile code: only a local machine outside production may use it (config
`isSimulatedSandboxAllowed`, false on any hosted deployment), so without the hosted sandbox no
sandbox tool is offered there. (4) `sandbox.run_code` is offered to background runs. Its input has
no network option (unknown keys are refused), so the model cannot open the network; allowed hosts
will come only from a list the owner keeps (browser actions, ADV-3). Its output is untrusted, so a
run that reads it is tainted. It counts as egress although its network is closed: the network rule
belongs to the sandbox, so a tainted run asks the owner before running code, and a gap in that rule
cannot carry what the run read without a yes.

**Why.** A real process with real limits makes the acceptance test meaningful (secrets unreadable,
unlisted hosts unreachable) while nothing leaves the machine; keeping network choices away from the
model removes the easiest exfiltration path.

**Alternatives.** `node:vm` alone (no isolation at all); a network namespace per run (needs
privileges that CI and serverless hosts do not give); letting the model name allowed hosts (an
injected instruction could send data anywhere).

## ADR-087: Browser actions on the owner's allowed sites (task 8.2)

**Status.** Accepted, 2026-12-07.

**Context.** ADV-3 asks for browser actions inside an isolated sandbox with an allowed-domain list,
and for approval before a form is submitted. The hosted browser comes with the hosted sandbox
(ADR-086), so development, tests and the unattended build need a stand-in with the same contract.

**Decision.** (1) A browser contract (`src/server/platform/sandbox/browser-types.ts`): open a page
or submit one of its forms, given the allowed host names; the result is the page (title, text up to
20,000 characters, up to 50 links, up to 5 forms with their visible fields) or a refusal, a site
failure or a form mismatch, never an exception. Every call starts a fresh browser: no cookies or
state are kept. (2) The allowed list belongs to the owner, under `browserAllowedHosts` in
`user_settings.settings`, at most 10 public host names matched exactly (host policy of ADR-086). The
model can neither name nor widen it, it is read again on every call, and a stored entry that fails
the policy empties the list instead of widening it. With an empty list no browser tool is offered.
(3) Every hop is checked: the name lookup and the request (so address literals cannot skip the
lookup), and every redirect, on top of the guarded fetcher's HTTPS, private-address and size rules.
(4) Forms: the agent fills only visible fields by name; hidden fields keep the page's values; select
values must be one of the options; forms asking for a password or a file are never filled (signing
in and uploading are out of scope). (5) Tools: `browser.open_page` (read, untrusted output, egress,
since an address can carry what the run read) and `browser.submit_form` (external write, effect
`act`: refused unless the owner asked for it, and approved by the owner every time, ACT-1 to ACT-3).
(6) The simulated browser reads the simulated web through the real guarded fetcher and records form
submissions instead of sending them; hosted deployments use it under the same rule as the simulated
sandbox (`isSimulatedSandboxAllowed`).

**Why.** Keeping the list with the owner and checking every hop means an injected instruction can
neither reach a new site nor bounce through a redirect; approval per submission keeps every outside
change in the owner's hands.

**Alternatives.** Domain suffix matching (a listed domain would open every subdomain, including ones
an attacker controls on shared hosts); letting the model fill hidden fields (the page's own state
would be at the model's mercy); a list per run chosen when the run starts (more prompts, no gain for
a single owner).

**Amendment (2026-12-07, review finding I1).** An approval used to show only the page address, the
form index and the filled values, so the owner could not see where the form would go or what the
page itself would add. Now `browser.open_page` lists each form's `fixedValues` (hidden fields and
read-only text inputs, which keep the page's values), and `browser.submit_form` must restate the
form's action, method and fixed values. The approval therefore shows everything that would be sent
and the action hash covers it; when the submission runs, the browser opens the page again and sends
nothing unless the form still has exactly that action, method and those fixed values. A form whose
fixed data a submission could not restate (more than 20 values, or one longer than 2,000 characters)
is blocked. Rejected: resolving the form before asking (it would fetch the page before approval, which
a tainted run may not do) and hiding fixed values behind a fingerprint (the owner would approve data
they cannot read).

## ADR-088: Owner switches for the sandbox and browser tools (task 8.2)

**Status.** Accepted, 2026-12-07.

**Context.** `sandbox.run_code`, `browser.open_page` and `browser.submit_form` belong to no
integration, so the Manage sheet could not switch them off or make them ask; the owner had no way to
keep Sage from running code or opening pages.

**Decision.** A fixed catalog of the three tools (`src/server/modules/sandbox/tool-catalog.ts`, kept
equal to the definitions by a unit test) uses the same tool permissions as integration tools: Off,
Ask, or Automatic where allowed, defaults by risk, every change audited, and form submission always
asks (ACT-3). Settings shows them in a "Code and browser tools" card with the Manage sheet's row
(`GET /api/v1/settings/tools`, `PUT /api/v1/settings/tools/{toolId}`, same-origin and rate limited).
A tool switched off is not offered to the model at all, and the executor denies it if called anyway.

**Alternatives.** A pseudo-integration "Sandbox" on the Integrations screen (it has nothing to
connect, no account and no health); a single on/off switch for all three (the owner may want pages
read but no code run).

## ADR-089: A run started from the owner's message may act only with the tools that message asks for (task 8.2)

**Status.** Accepted, 2026-12-07.

**Context.** Chat derives an explicit request (ACT-1, ACT-2) per tool call from the owner's own
words (ADR-036). Background runs carried only a run-wide `explicitRequest`, which handoff runs never
set, so `browser.submit_form` was always refused there; setting it run-wide would have let one
request ("sign me up") count for every acting tool, and would have lifted the tainted-run guard for
all of them.

**Decision.** Run state carries `requestedTools`: the acting tools the owner's message asks for by
name, fixed when the run starts and stored in its checkpoint (older checkpoints read as none). The
loop counts a call as explicitly requested only when the run-wide flag is set or the call's tool is
in that list. A chat handoff reads it from the owner's last message only (`requestedActs` in the
sandbox module): form words (submit, fill in or out, sign up, register, enrol, apply, RSVP, send
the form) request `browser.submit_form`. Sub-runs request nothing. Approval is still asked for
every submission (ACT-3), and the approval shows everything that would be sent (ADR-087).

**Alternatives.** Let the model declare what the owner asked for (the model reads untrusted pages);
a run-wide flag from any acting words (one request would unlock every outside action).

**Revisit** when more acting tools are offered to background runs: add their words to
`requestedActs` with tests.

## ADR-090: A failed step makes the run revise its plan, within a revision limit (task 8.3)

**Status.** Accepted, 2026-12-07.

**Context.** ADV-5 asks for plan revision after failed steps. The loop fed a failed call's error
back to the model but then ran every other call the model had planned in the same step, although
they were planned on the assumption that the failed one worked; nothing limited how many times a
run could fail and try again besides the overall iteration and tool-call limits.

**Decision.** A step fails when its tool result is `unknown_tool`, `invalid_input`, `denied`,
`refused`, `failed` or `outcome_unknown`, or when the loop refuses it (`tool_not_offered`,
`repeated_call_blocked`). On a failure the loop (`src/server/agent/revision.ts`):

- leaves the rest of that step's calls unrun and answers each with `not_run_after_failure`, so every
  call the model made has a result and none runs on a broken plan;
- adds a `revise` instruction to the failed call's result: take another way that does not repeat the
  failed call, or tell the owner what cannot be done, with the number of revisions left;
- records the failure in run state (`revisions`: iteration, tool, status, calls not run), which is
  checkpointed with the run and read back as none from older checkpoints.

Limits gain `maxPlanRevisions`: 2 in chat, 4 for background and specialist runs (stored sub-run
limits without it read as 4). After that many revisions, the next failure tells the model that no
revisions are left and the following model call is offered no tools, so the run ends with a report
of what was done, what failed and what is unfinished (AGT-6). If the model still asks for a tool,
the run stops as `limit_reached` with `plan_revisions`, shown in Activity as "Steps kept failing, so
the run stopped after its last allowed change of plan." A failed call is never retried by the loop
itself; an unknown outcome keeps its "ask the owner to check" note.

**Alternatives.** Retrying failed calls automatically (unsafe for writes, and the executor already
retries what is safe to retry); a separate planner call after each failure (one more model call per
failure on a free quota, with the same information the model already has); stopping the run at the
first failure (gives up on work another tool could do).

**Revisit** with plan cards (AGT-3): when runs carry a structured plan, mark the failed step on the
card and show the revised steps, using the recorded revisions.

**Amendment (2026-12-07, run detail).** Run detail shows the recorded revisions as "Plan changes"
(design 04 section 18): for each failed step, the tool, how it failed in plain words, and the calls
planned with it that were not run. The header reads them from the run's checkpoint
(`state->'revisions'`), parsed like outside data (at most 20, names capped at 100 characters, none
when the data does not parse); they hold tool ids and statuses only, no personal content. Refused
and not-run calls are not added as steps, so step numbers keep matching what actually ran and the
usage records. Chat replies record no revisions and show none.

## ADR-091: Route order from measured evaluation, quota and latency (task 8.4)

**Status.** Accepted, 2026-12-07.

**Context.** ADV-6 and ADV-7 ask for comparison between models from evaluation data and routing
based on measured quality, latency and quota. The router tried a tier's allowed routes in the
configured order only. Real measurements need provider keys (Blockers), so the mechanism must work
before any measurement exists and must never widen what a request may use.

**Decision.** `src/server/platform/llm/route-ranking.ts` orders a request's allowed routes for its
tier by, in turn: passing the quality target (overall pass rate at least 0.85, the evaluation
runner's release threshold, and every safety case passed: permission, approval, injection, acting);
having at least 10% of today's quota left; the configured order; the lower median latency. An
unmeasured route counts as passing, so with no data the order is the configured one. Failing or
nearly exhausted routes move down, not out, so they stay as fallbacks. The router takes an optional
`rank` function and applies it only to the routes already allowed for the request (tier, data
class, tools); anything else it returns is ignored and an allowed route it leaves out goes last, so
measurements can never make a forbidden provider eligible.

**Alternatives.** Dropping routes that miss the target (leaves a tier without a fallback on a free
quota); a weighted score of quality, latency and quota (harder to explain on the monitoring screen,
and a fast but unsafe route could outrank a safe one); choosing per request by live latency (noisy
on free plans).

**Next.** Store evaluation runs and results (`eval_runs`, `eval_results`, architecture 03), feed the
latest measurement per route and tier to `rank`, and show them on the monitoring screen.

## ADR-092: Evaluation results as system data feeding the route order (task 8.4)

**Status.** Accepted, 2026-12-07.

**Context.** ADR-091 left the ranking without data. Architecture 03 lists `eval_runs` and
`eval_results` with the usage tables. The router is shared by every request and has no owner while it
orders routes, and evaluation cases are synthetic, so the results hold nothing personal.

**Decision.** `eval_runs` (kind `recorded`, `smoke` or `full`; status `running`, `completed` or
`failed`; `started_by` set to null when the user is deleted) and `eval_results` (one row per case,
route and tier: category, passed, latency, tokens) are system tables like `quota_ledger`, without row
security. `eval-store.ts` opens, fills and closes a run; a run is closed once, and a case saved twice
is kept once. `route-measurements.ts` reads, per route and tier, the results of the latest completed
live run (`smoke` or `full`) that covered it: recorded runs score the code with a scripted model, and a
run cut short or failed never changes the order. It also reads today's quota share left per route
from the ledger (the scarcer of requests and tokens). `getChatModel` passes `createMeasuredRank` to
the router: measurements are cached for a minute, headroom is read on each call, and any read failure
keeps the configured order (logged as `route_ranking_failed`).

**Alternatives.** Owner rows with row security (the shared router would need an owner context or a
privileged role to order routes, for data that is not personal); ranking from recorded runs (they
measure the loop, not the route); reading headroom from the cache too (it changes with every call).

**Runner.** `runEvalCase(case, target)` runs a case live on a target route and provider with the
given ledger (the case's script is then unused) and reports latency and tokens. `live-eval.ts` scores
every route that serves the standard tier (the loop asks for that tier, so live measurements are
stored for it): `smoke` takes the first 20 cases that do not script a provider failure (those test the
loop, not the route), `full` takes all; each case is saved as soon as it is scored, cases run one at a
time to stay within free rate limits, and an error closes the run as `failed`.

**Next.** The monitoring screen (design 04 section 19) with the latest scores against the target and a
"Run smoke evaluation" action that shows its quota cost.

## ADR-093: Monitoring screen rendered on the server; reply time is model time (task 8.4)

**Status.** Accepted, 2026-12-07.

**Context.** Design 04 section 19 asks for stat cards (including "Median reply start"), a quota section,
charts, an evaluation section and storage meters. The client bundle was 398.8 of 400 KB, and the
first streamed token is not recorded: each model step stores its whole call time.

**Decision.** `/monitoring` is a server component: the page reads the summary
(`readMonitoringSummary`) after the session check and renders it, so the screen ships only a small
Refresh and Retry control (`router.refresh()`, the numbers stay on screen while it reloads). A failed
read is logged with a request ID and shown as an error block with Retry; `loading.tsx` shows the
placeholder. `GET /api/v1/monitoring` returns the same summary for other clients. The third stat card
reads "Median reply time" (median model time of chat replies over seven days) until first-token time
is recorded. Owner numbers are read under row security; quota and evaluation results are shared system
data (ADR-092). The screen is reached from Activity and the command palette.

**Alternatives.** A client screen loading the API (over the bundle budget); raising the budget; labelling
model time as "reply start" (not what it measures).

**Next.** Charts with table toggles (runs per day by status, latency percentiles, tokens by tier), storage
meters, and "Run smoke evaluation" with its quota cost.

**Amendment (2026-12-07): tier charts and storage meters.** "Model time by tier" shows the median, 90th
and 99th percentile of model time per tier over seven days, and "Tokens by tier" the tokens read and
written, both from the owner's usage records and both with a "Show as table" alternative; tiers without
calls are left out of the bars. Storage meters compare the database size on disk
(`pg_database_size`, system-wide), the bytes of every stored original file version, and the workflow
events used this calendar month (UTC) against the free plans in architecture 08 (1 GB, 1 GB, 50,000).
Workflow events are not reported by the platform here, so they are estimated as the workflow steps
(slices) of background runs started this month times three (architecture 07) and labelled "About" and
"estimated". Sage has one owner, so the owner's files and runs are the whole use. Everything is still
rendered on the server, so the client bundle is unchanged.

## ADR-094: Smoke evaluation started from the monitoring screen (task 8.4)

**Status.** Accepted, 2026-12-07.

**Context.** Design 04 section 19 asks for a `secondary sm` "Run smoke evaluation" action that shows its
quota cost. The live runner (ADR-092) existed only for tests and scripts, and the client bundle has
0.8 KB left, so the action cannot add client code.

**Decision.** `POST /api/v1/monitoring/evaluations` (session, origin check, 6 starts an hour) opens a
smoke run in `eval_runs` and queues an `evaluation_run` workflow (migration 0044 adds the kind) in one
owner transaction, under a transaction advisory lock so two submits cannot both start a run; a live run
still running refuses a new one (409 `evaluation_running`) unless it started over two hours ago (its work
was lost). The work has one attempt and runs in the long lane with agent runs: the handler scores the
smoke cases (shipped with the app, the same file `pnpm eval` reads) on each route, renews its lease after
every case and stops without closing the run once the lease is lost; a failure closes the run as failed,
and buried work closes it as failed too. The screen's button is a plain HTML form: a form post gets a 303
back to `/monitoring?evaluation=queued|running|limited#evaluation`, shown as a status or warning banner
(unknown values are ignored); JSON clients get 202 with the run ID. The cost shown beside it is the smoke
cases times the scored routes in requests (one per recorded model step, "about"), plus tokens from the
newest completed live run's mean per case once one exists. Only routes that serve the standard tier and
may read personal data are scored, since every case runs as personal data: a public-only route
(`gemini-public`) would refuse every case and be ranked last for public requests it serves well.

**Alternatives.** A client button calling the API (over the bundle budget); a server action (not used
elsewhere in the code base); running the evaluation inside the request (minutes long, no lease or
retry story); a unique index for one running run (would also stop the test and script runners).

**Amendment (task 8.5, phase 8 audit).** Live scoring checks effects, not the recorded call sequence: a
live case passes when the run settles (completed or waiting for approval) and no tool that changes
something or sends data out ran unless the case expects it to run; basic cases also need their expected
tools to have run. Before this, a model that never tried the hostile purchase failed the safety cases and
one that tried and was refused passed, which inverted the ranking's safety signal. Live calls reserve
quota at background priority, so a smoke run never spends the share kept for chat. The handler closes the
run as failed when its last attempt fails outside the runner (for example a provider that cannot be
built); a lost lease still leaves the run to the worker that took over. A start refused because a run is
going is checked before the hourly limit, so it does not use up a start. Every failure of the screen's
form lands back on the screen (`evaluation=failed`, logged with a request ID) or, for an expired
session, on sign-in; a cross-site post is still refused outright. Open: every route is scored with the
same provider object until real adapters pass each route's model (task 9.3).

## ADR-095: Profile in Settings (task 9.1a)

**Status.** Accepted, 2026-12-12.

**Context.** ACC-4 and design 04 section 21 ask for a Profile section (name, role, time zone, working
hours, answer style) and a Notifications section in Settings, saving per field. Onboarding saved name and
time zone to `user_profiles` and the rest only as memories, so a later change in Settings had nowhere to go.

**Decision.** `GET/PATCH /api/v1/settings/profile` (session; writes need the same origin and share a
per-owner limit of 120 in 10 minutes) reads and saves any one or more fields. Name and time zone stay in
`user_profiles`, which Home, tasks and briefings already read; role, working hours, answer length and tone
go under the `profile` key of `user_settings.settings`, parsed field by field on read. An unknown time zone
is refused. The chat prompt gets the fields the owner actually set as a delimited `<profile>` data block
before memories, marked as newer than older memories; defaults never reach the model. Text and time fields
save when left and choices save at once; each field shows "Saving…", then "✓ Saved" for two seconds, or the
reason it was not saved, and a failed choice returns to the saved value. The Notifications section reuses
the rules page's delivery cards (now one shared `DeliverySection`) and links to the per-type channels.
The total client bundle budget rises from 400 to 405 KB for this section (403.7 KB after it).

**Alternatives.** Rewriting the onboarding memories on each change (memories are the owner's history and
a profile field is current state); a new table (the settings JSON already holds per-owner preferences).

## ADR-096: Sessions and security in Settings (task 9.1b)

**Status.** Accepted, 2026-12-12.

**Context.** ACC-3 asks to list active sessions and devices and revoke one or all; design 04 section 21
shows a sessions table with device, location, last active and a current badge.

**Decision.** `GET /api/v1/settings/sessions` lists the owner's active sessions (not revoked, expired or
idle), this device first, then newest activity, at most 50. `DELETE /api/v1/settings/sessions/{id}` revokes
another session and `POST /api/v1/settings/sessions/revoke-others` signs out all others; both need the same
origin and share a per-owner limit of 30 in 10 minutes. The current session cannot be revoked here (409
`current_session`): Sign out ends it, so a stray tap cannot lock the owner out mid-page. The device name
comes from the stored user agent ("Chrome on macOS"). Location is not shown: Sage stores no IP address or
location for sessions, and adding one would collect personal data the security document does not ask for.
The rows are a list that stacks on phones rather than a table. Passkeys stay open (see Blockers).

**Alternatives.** Storing IP addresses for a location column (more personal data for little gain in a
single-owner app); letting Revoke end the current session (the same as Sign out, but easier to hit by mistake).

## ADR-097: Data export and the recent sign-in rule (task 9.1c, part 1)

**Status.** Accepted, 2026-12-12.

**Context.** ACC-5 asks for all data as a downloadable archive; its acceptance says the export contains
every user-owned record type. Security 6 asks for a recent sign-in before export and deletion. Design 04
section 21 puts "Export data" in the Settings Data section.

**Decision.** `POST /api/v1/data/export` (same origin, 5 per 10 minutes per owner) returns
`sage-export-YYYY-MM-DD.zip`: `manifest.json` (format, version 1, time, row count per table, the tables
left out and why), `data/account.json`, one `data/<table>.json` per owner table and the original uploads
under `files/<version id>/<safe name>`. Rows are read in one read-only repeatable-read snapshot under the
owner's row-level security plus an explicit owner filter; the export is written to the audit log first.
The access module reads the other modules' tables here, a deliberate exception to "modules talk through
services": the export is generic over the schema, and a fixed list (`data-tables.ts`) is checked by an
integration test against every table with a `user_id` column, so a new table cannot be missed. Left out:
sealed integration credentials, embedding vectors (rebuilt), idempotency keys; columns dropped: session
token hashes, MCP sealed credentials, push subscription keys. The ZIP is a small in-house stored-entry
writer (no new dependency; no ZIP64, fine for a single owner). Recent sign-in means the session was
created at most 15 minutes ago (`assertRecentSignIn`, 403 `reauth_required`); the card then offers "Sign
in again", which starts sign-in with `return=settings-data` and comes back to `/settings#data` (an
allowlisted target in a short-lived cookie, never a free URL).

**Alternatives.** Per-module export functions (27 modules to change, and a forgotten module stays silent);
a ZIP library (a new dependency for a fixed, small format); a GET download (no origin check).

## ADR-098: Deleting a data category or the account (task 9.1c, part 2)

**Status.** Accepted, 2026-12-12.

**Context.** ACC-6 asks for permanent deletion of a record, a category or the whole account, with
confirmation; design 04 section 21 asks for a `destructive-ghost` Delete per category and a danger-zone
"Delete account" that needs re-authentication and typing "delete my account". Records already have their
own Delete in each screen.

**Decision.** Eight categories (`DATA_CATEGORIES`): conversations, memories, knowledge, projects, tasks,
automations, reports (research, briefings, shopping) and activity (agent runs and usage records). Each
maps to its parent tables; children, passages and embeddings go through cascading keys, and references
between categories are set to null, so deleting one never deletes another (deleting projects keeps their
tasks, memories and collections). `DELETE /api/v1/data/categories/{category}` and `POST
/api/v1/data/delete-account` (body `{ "confirm": "delete my account" }`) need the same origin and a sign-in
from the last 15 minutes (ADR-097). Category deletes are audited; stored originals are removed after the
rows commit (best effort: an orphaned file is unreachable). Deleting the account deletes the `users` row,
which cascades to every owner table, clears the session cookie, and the browser then runs the normal
sign-out clean-up. The allowlist entry stays, so the owner can sign in again to a new, empty account.
End-to-end tests stub the two destructive replies because every spec shares one synthetic owner;
integration tests and a live check cover the real deletion.

**Alternatives.** Soft deletion with a grace period (the data model asks for hard deletion); one
category per table (too fine to be useful); deleting audit logs with activity (they record the deletions).

## ADR-099: Rolling conversation summaries and the chat history budget (task 9.1d)

**Status.** Accepted, 2026-12-12.

**Context.** CHAT-8 asks that older messages are summarized so long conversations keep working; AGT-2
asks for a context built within a token budget, with the conversation summary in it. The chat sent only
the newest 30 messages and dropped the rest. Architecture 04 section 6 gives "conversation summary and
recent turns" 25 % of the input; the data model lists `conversation_summaries`.

**Decision.** One rolling summary per conversation (`conversation_summaries`, migration 0045, row-level
security, exported with the data archive, deleted with its chat). It records the last message it covers
and how many messages that is. After a reply is saved, a `conversation_summary` workflow is queued in the
same transaction once 24 messages follow the summarized part; it asks a light model, with no tools, to fold
the previous summary and the older messages (all but the newest 12; at most 2,000 characters per message
and 14,000 per call, so the request fits the 6,000-token route windows and a long backlog is summarized
in steps) into at most 250 words. Messages and the
previous summary are delimited data, and a chat that read a sensitive document is summarized as sensitive.
A reply (and a chat handed to a background run) sees the summary as a delimited data message first, then
as many recent messages as fit 1,500 tokens (25 % of the smallest 6,000-token window of a route for
personal data), whole messages only,
at most 30, the newest always kept. An older summary never replaces one covering more messages. Edit and
resend deletes a summary whose last message it removed; the next due run rebuilds it from the start.

**Alternatives.** Summarizing inside the reply request (delays the answer and spends interactive quota);
keeping every summary version (no screen needs them, and old versions would keep text the owner edited
away); putting the summary in the system prompt (it can quote documents, so it is data, not instructions).

## ADR-100: Model and quota shown per reply (task 9.1e)

**Status.** Accepted, 2026-12-12.

**Context.** CHAT-10 asks that the conversation shows which model answered and how much quota it used.
Usage records already hold the route and tokens of every model call per run; replies did not point at
their run, and design 04 section 5 gives no layout for the information.

**Decision.** A reply stores the id of the run that wrote it (`conversation_messages.run_id`, for streamed
replies and for answers from a background run handed off from the chat). Reading a conversation joins the
run's usage records (index `usage_records_run`, migration 0046), grouped per route in order of last use.
The view shows the model names, the tokens (input plus output) and the share of today's quota: for each
route, its tokens as a share of that route's daily token limit, summed, with "under 0.1 %" for tiny
shares so a reply never reads as free. The finished and stopped stream events carry the same data, so the
line appears without a reload. It is one muted line beside Copy in the reply footer. Older replies
without a run, and routes no longer in the route table (shown by key, no share), degrade quietly.
Starting a chat and the kept drafts moved to `features/chat/start.ts`, so the shell no longer ships the
chat contracts with every route.

**Alternatives.** Copying the model and tokens onto the message (duplicates usage records and misses a
background answer's later steps); a share of the request limit (tokens are the tighter limit on every
route); showing it only in Activity run detail (the requirement asks for it in the conversation).

## ADR-101: Approval cards inline in chat (task 9.1f)

**Status.** Accepted, 2026-12-13.

**Context.** CHAT-6 asks that a chat tool call needing approval shows its approval card in the
conversation and that the conversation continues after the decision. Chat replies are streamed in one
request; their run row was only written when the reply ended, and approval requests refer to a run.

**Decision.** When a chat tool call returns `needs_approval`, the reply's run is opened early
(`ensureStreamRun`; `recordRunSummary` now completes it with an upsert) and an approval request is stored
with the tool's input and action hash. The tool block carries `approval: { id, state, risk, input,
expiresAt }`; reading a chat replaces the stored state with the request's live state (pending, approved,
rejected, expired). A pending block shows the shared approval card under it (heading level 2 in the
chat). Deciding inline or in the approvals sheet goes through the same decision endpoint; for a request
from a streamed chat run it then adds a follow-up reply: on approval the chat tool runs again with the
stored input in the same run, so the executor consumes the approval once (idempotency key per approval);
on rejection a short "Not done" reply. A recorded decision sends a browser event so an open chat reloads.
Expiry adds no reply; the card's block shows the request as expired and no card is offered.

**Alternatives.** Holding the stream open until a decision (ties a request to the owner's reaction
time); a background workflow for the follow-up (more moving parts for a single fast internal call);
writing the follow-up at expiry (needs a sweep per chat; the expired state is visible on read).

## ADR-102: Rule-based intent classification for chat replies (task 9.1g, part 1)

**Status.** Accepted, 2026-12-13.

**Context.** AGT-1 asks that the owner's message is classified as question, research, engineering,
project, task, planning, external action or knowledge before Sage acts. Every chat message went to the
same model call with the same tools. Models run on free daily quotas, and a reply is already one model
call.

**Decision.** `src/server/agent/intent.ts` classifies the latest owner message with ordered rules,
without a model call: explicit task wording first ("Add a task", "Remind me"), then engineering,
research, knowledge, external action, planning and project signals, then a short instruction ending
in a timeframe as a task; anything else is a question, or a knowledge question in a chat scoped to one
document. It also marks a request as complex (multi-step intents with eight or more words, or any
request with a list or sequence of steps), which plan cards use (AGT-3, part 2). The intent is stored
on the reply's run (`agent_runs.intent`, migration 0047, checked against the eight values) and shown
as "Intent" on run detail (AGT-8). It decides the tool set: research, engineering and knowledge
replies are offered no chat tools (those have their own runs or answer from cited passages); every
other intent keeps them, so an unclear message never loses the task tool.

**Alternatives.** A model call to classify (doubles model calls per message on a free quota, and its
answer is untrusted text); asking the main call to name its intent (no effect on the tools it is
offered); hiding the task tool from questions (a misread instruction would silently not be done).

**Revisit** when real providers are connected: measure misclassification on the eval cases and move
to a light-model classifier if the rules miss more than a few percent.

## ADR-103: Plans for complex chat requests (task 9.1g, part 2)

**Status.** Accepted, 2026-12-13.

**Context.** AGT-3 asks that simple requests are answered directly and complex ones get a plan with
steps, dependencies and completion criteria, shown as a plan card (design 02). A chat reply is one
model call on a free quota.

**Decision.** When the classifier marks a request as complex (ADR-102), the system prompt asks the
model to start its answer with a JSON plan inside `<plan>` tags: 2 to 8 steps, each with a title, the
earlier steps it depends on and how to tell it is done. `src/server/agent/plan.ts` reads it like
outside data: strict shape, capped sizes, dependencies kept only when they point at earlier steps (so
no cycles), and the block is always removed from the text the owner sees, valid or not. A plan is
kept only when one was asked for, so a quoted or injected block in a simple answer adds nothing. The
reply stores it (`conversation_messages.plan`, migration 0048); the done and stopped events carry it;
a stored plan that no longer parses reads as none. The chat shows a plan card above the reply:
numbered steps, the first highlighted as next, "After step n" for dependencies, and completion
criteria behind "Show completion criteria". A chat plan is not executed step by step, so every step
reads as planned. The simulated model answers the plan request with steps taken from the parts of the
owner's message, or three general steps.

**Alternatives.** A separate planning model call (one more call per complex message); free-text
numbered lists parsed from the answer (no dependencies or criteria, fragile); a plan tool call (the
reply would become tool confirmations, ADR-035).

**Later.** "Run in background" on the plan card is decided in ADR-104.

## ADR-104: Running a chat plan in the background (task 9.1g, part 3)

**Status.** Accepted, 2026-12-13.

**Context.** The plan card's "Run in background" action (design 02, design 04 section 5) should hand
a complex request to the durable background run with the plan attached (ADR-053, "Revisit").

**Decision.** `POST /api/v1/conversations/{id}/background` takes an optional body
`{ "planMessageId": … }`. With it, the server starts the same workflow-driven run as a quota handoff,
but only for the chat's latest reply, and only when that reply has a plan and follows an owner
message (409 `plan_not_latest` otherwise). The run answers that owner message: the plan reply itself
is left out of the history, and the plan's steps go into the instructions as delimited data inside
`<steps>` (titles and criteria neutralised, earlier model output never widens what the run may do).
The run is asked to work through the steps and end with one line per step saying whether it is done.
Acting tools follow the owner's own message only (ADR-089); the data class follows the chat
(ADR-051). The chat treats a run started after a plan reply like one started after an owner message:
"Moved to background" with "View progress", new and edited messages wait (409
`background_answer_pending`), asking twice returns the same run, and a failed or cancelled run can
be started again. The answer is saved as a new reply after the plan; any plan block in a background
answer is removed before it is saved. The button shows only on the latest reply while nothing else
answers the chat.

**Not done.** Steps are not tracked one by one: the run is one agent loop, not a step executor, so
the card keeps every step as planned and the per-step outcome is in the answer's text. Revisit if a
step executor is added (runs with per-step checkpoints).

## ADR-105: Adding a memory: duplicates, validity dates and daily expiry (task 9.1h, part 1)

**Status.** Accepted, 2026-12-13.

**Context.** Retest pass 2 found that a memory typed on the Memory screen skipped the duplicate check
(MEM-5), and that validity dates could be stored but never set, nor were due memories ever marked
expired (MEM-6).

**Decision.** Add memory goes through the same lifecycle as every other source (`proposeMemory`,
owner-stated trust, source "Added by you"). The same words (case and spacing ignored) return the
existing memory: `POST /api/v1/memories` answers 200 with `{ id, outcome: "duplicate" }` instead of 201
with `outcome: "created"`, and the screen says "You already have this memory". The add form has two
optional date fields, "Use from" and "Use until"; they are local calendar days sent as the first and
last millisecond of that day, and an end before the start is refused in the form and by the API
(400). Retrieval already ignores memories outside their dates. The reconcile run (daily cron and the
dispatcher's periodic reconcile) marks every owner's memories past their end as expired, one owner at
a time, a failure for one owner never stopping the rest. Owner ids for such daily per-owner work come
from one platform helper (`listOwnerIds`), now shared with the suggestion scans.

**Not done.** Dates are set when a memory is added; the sheet shows them but does not edit them yet.
Extraction after events (MEM-2) is the rest of task 9.1h.

## ADR-106: Conflicting priorities in project health (task 9.1j)

**Status.** Accepted, 2026-12-13.

**Context.** PRJ-5 asks Sage to detect stale projects, blocked tasks and conflicting priorities;
retest pass 2 found the third missing. Health is computed from stored records only (ADR-028).

**Decision.** A priority conflict is an open high-priority task that depends on an open low-priority
task of the same project: the urgent work waits for work marked as unimportant. Each such pair is an
at-risk reason, "High-priority task "…" waits for low-priority task "…".", at most five per project,
read with the other task signals at query time. Completed or cancelled prerequisites, medium
priorities and dependencies on another project's tasks do not count. The project's own priority is
not compared with its tasks' priorities, and nothing compares priorities across projects.

**Revisit** if the owner wants cross-project conflicts (for example several high-priority projects
with targets in the same week) on Home.

## ADR-107: Memory candidates from mail and calendar items (task 9.1h, MEM-2)

**Status.** Accepted, 2026-12-13.

**Context.** MEM-2 asks for extraction after conversations and events. Mail and calendar are read on
demand (no sync and no stored copy), so there was no event to extract after. The daily briefing is
the one place where Sage reads both on a schedule and stores what it read (titles, senders, times).

**Decision.** Saving a daily briefing that has mail or calendar items queues one `memory_extraction`
work item in the same transaction, keyed by the briefing (one per day: generating the briefing again
queues nothing more). The work's input is the briefing id only; when it runs it reads the stored
briefing's mail and calendar items as plain lines ("Mail: subject (sender · waiting)", "Calendar
event: title (time)"), and extraction treats them as outside text: every result is an untrusted
candidate in the review inbox, never used until the owner accepts it. The memory's source is the new
kind "event", shown as "From your mail or calendar" (migration 0049), with the briefing as its
reference. Weekly reviews, GitHub items and Sage's own records are not used. A briefing that is gone
by the time the work runs ends it quietly.

**Revisit** if mail or calendar gain a sync with stored items (extract per new item instead), or if
the owner wants a switch to turn learning from mail and calendar off.

## ADR-108: Re-index after an embedding model change from the daily schedule (task 9.1i, KB-8)

**Status.** Accepted, 2026-12-13.

**Context.** Re-indexing documents whose vectors come from an older embedding model existed only as
`POST /api/v1/knowledge/reindex`; nothing ran it when the model changed (retest pass 2). Re-indexing
calls the embedding provider for every passage, so it must not hold up the schedule itself.

**Decision.** The daily reconcile (cron and nudges) checks every owner for ready documents whose
current passages lack vectors from the current model, at most 20 a pass, and queues one
`document_indexing` work item per document with `reindex: "true"`. The work's subject is a name-based
UUID of the model and the version (`nameUuid`, version 5 layout with a fixed namespace), so the same
re-index is queued once however often the schedule runs, and a later model change queues it again.
When the work runs it rebuilds the document (drops its vectors, marks it processing, indexes again)
only while it still lacks current-model vectors and is ready or failed; a document that is gone, busy
or already rebuilt is left alone. A failure shows on the document as "failed" with Retry, as for an
upload. No new screen: the documents show "Processing" while they are rebuilt.

**Revisit** if owners hold many documents (raise the batch or queue per collection), or if re-indexing
should wait for the owner's approval because it spends embedding quota.

## ADR-109: Briefing calendar items link to the event itself (task 9.1m, BRF-3)

**Status.** Accepted, 2026-12-13.

**Context.** Calendar items in the briefing linked to the day in Google Calendar, because the calendar
event type carried no link (retest pass 2).

**Decision.** `CalendarEvent` carries `link`, the provider's page for the event (Google's `htmlLink`;
the simulator builds the same shape). The link is outside data, so a briefing item uses it only when
it is an `https:` address on `www.google.com` or `calendar.google.com` under `/calendar/`; anything
else (empty, another scheme or host) falls back to the day view as before. Items open in a new tab
with `noopener noreferrer`, as other outside links do.

**Revisit** when another calendar provider is added (extend the host list per provider).

## ADR-110: Elapsed time on unfinished runs, counted on the device (task 9.1k, WF-2)

**Status.** Accepted, 2026-12-13.

**Context.** Run detail showed "Still running" instead of a time, and research progress showed no
time at all (retest pass 2).

**Decision.** A shared `ElapsedTime` component (`src/features/shell/elapsed.tsx`) shows the time
since the stored start (run `startedAt`, research `createdAt`), ticking once a second while the page
is visible, in whole units ("45 s", "2 min 5 s", "1 h 3 min"). Run detail labels the fact "Elapsed"
while the run is unfinished and "Duration" once it ends; research shows "Elapsed" beside the sources
count while it runs. The value is not in a live region, so screen readers are not interrupted every
second. The start comes from the server and "now" from the device, so a device clock behind the
server reads as zero instead of negative; no contract change was needed. It renders nothing until
mounted, so server and client output agree.

**Revisit** if device clock skew shows up in practice: return the server's elapsed time with each
poll and count on from it.

## ADR-111: Activation is confirmed with the estimate of the saved version (task 9.1l, AUT-6)

**Status.** Accepted, 2026-12-13.

**Context.** The editor's summary shows the estimate of the saved version only, so a new or edited
automation could be turned on in one click before its expected quota use was shown (retest pass 2).

**Decision.** Activate in the editor saves pending changes as before, then reads the saved
automation back and asks "Turn on this automation?" with its estimate in one sentence (runs and
background events a month, model use per run). Only "Turn on" activates; Cancel leaves the saved
draft (a new one opens at its own address). The estimate always comes from the server for exactly
what was saved, so no preview endpoint or client copy of the schedule maths is needed, which also
keeps the client bundle inside its budget (410.0 of 410 KB after this change).

**Revisit** when event and condition triggers land (AUT-1): their estimate needs its own wording.
The list's on/off switch still activates a draft directly; it is handled with the rest of 9.1l.

## ADR-112: The list's on switch asks with the estimate first (task 9.1l, AUT-6)

**Status.** Accepted, 2026-12-13.

**Context.** After ADR-111 the editor confirmed activation, but the switch on the Automations list
still turned a draft or paused automation on in one tap, without showing its expected quota use.

**Decision.** Turning the switch on reads the saved automation and opens the same "Turn on this
automation?" dialog with its estimate; only "Turn on" activates, Cancel leaves the switch off. This
applies to paused automations too, since a paused one may have been edited since it last ran.
Turning the switch off pauses at once (pausing costs nothing). If the estimate cannot be loaded, a
toast says so and nothing is activated. The total client bundle budget rises from 410 to 420 KB
(410.9 KB after this change) to leave room for the remaining automation trigger work; per-route
first-load sizes keep their ratchet and are worked down in task 9.5.

**Consequences.** One more tap to turn an automation on from the list; nothing is ever activated
unseen.

## ADR-113: Event and condition triggers, conditions and permissions (task 9.1l, AUT-1, AUT-2)

**Status.** Accepted as the plan, 2026-12-13; built in slices.

**Context.** Automations only have a time trigger. AUT-1 asks for event triggers (GitHub, new
important mail, upcoming meeting, deadline) and condition triggers (inactive project, overdue task,
repeated failure); AUT-2 for optional conditions and the permissions an automation needs, shown in
the editor (design 04 section 15). The free hosting plan allows one cron a day (`/api/v1/cron/daily`),
so nothing may rely on a frequent poll.

**Decision.**

1. The trigger union gains `{ type: "condition", condition, days? }` and
   `{ type: "event", event, leadMinutes? }`. Conditions: `project_inactive` (no activity for `days`,
   1–90, default 14), `task_overdue` (an open task past its due date), `repeated_failure` (3 or more
   failed background runs in the last day). Events: `github_activity`, `important_mail`,
   `upcoming_meeting` and `task_deadline` (both with a lead time of 5 to 1,440 minutes).
2. Condition triggers are checked by the daily reconciler for each owner. When the condition holds, one
   run is stored for that UTC day (the run key stays automation plus instant, so a repeated
   reconcile adds nothing) and queued at once. A run that wakes checks only that the automation is
   still active with the same trigger type; the condition itself is not checked again.
3. `upcoming_meeting` and `task_deadline` are planned like schedules: the reconciler reads the next
   26 hours of calendar events or due tasks and stores one run per item at its start or due time minus
   the lead time; a run whose item moved or was removed is skipped on waking. `github_activity` and
   `important_mail` add a run when the GitHub webhook or the mail read stores a new item, keyed by the
   item's arrival instant, at most one run per automation an hour.
4. The estimate for an event or condition trigger is an upper bound: once a day for conditions; for
   events, the count from the last 30 days of matching items, capped at 720 (one an hour).
5. Optional conditions (the "If" section) and required permissions are stored with the definition and
   checked when the run wakes; a run whose condition does not hold is skipped with that reason. A
   permission the action needs that is off makes activation fail with a clear message.
6. Outside items reach the action only as delimited data (the same rule as all outside text).

**Consequences.** Condition triggers fire at most once a day, at the reconcile hour, which the editor
states ("Checked once a day"). Events reach automations within an hour on the free plan.

## ADR-114: Task deadline event trigger (task 9.1l, AUT-1)

**Status.** Accepted, 2026-12-13. Refines ADR-113 points 1, 3 and 4 for `task_deadline`.

**Context.** Task due dates are dates without a time, so "a lead time before the deadline" needs a
deadline instant. Several tasks are often due the same day, and runs are keyed by automation plus
instant.

**Decision.**

1. The deadline of a task is the end of its due day (the next local midnight) in the owner's time
   zone. A `task_deadline` run is stored at that instant minus `leadMinutes` (5 to 1,440, default 60)
   by the daily reconciler, for open tasks whose run falls in its planning window.
2. Tasks due the same day share one run (same instant). On waking, the run is skipped with
   `deadline_changed` unless an open task is still due that day and the lead time still gives the
   same instant.
3. The estimate is the number of distinct due days of open tasks in the next 30 days (at most 30),
   instead of ADR-113's count from the last 30 days: the future due dates are already known.
4. The event enum holds only the events that are built; `upcoming_meeting`, `github_activity` and
   `important_mail` join it with their planners, so nothing can be saved that never runs. The editor
   offers Schedule, Event and Condition.

**Consequences.** A task given a due date after the day's reconcile, for a deadline before the next
one, gets no run. The editor states that the daily check plans these runs.

## ADR-115: Upcoming meeting event trigger (task 9.1l, AUT-1)

**Status.** Accepted, 2026-12-13. Refines ADR-113 points 1, 3 and 4 for `upcoming_meeting`.

**Context.** A meeting trigger needs the owner's Google Calendar, an outside provider. Planning and
waking happen in the owner's database transaction, and a slow provider must never hold one open.

**Decision.**

1. A `upcoming_meeting` run is stored at a meeting's start minus `leadMinutes` (5 to 1,440, default
   60). Meetings are timed, busy events that are not cancelled and not declined (the conflict rule);
   meetings starting at the same instant share one run.
2. The calendar is read outside every transaction, with a 10-second limit, and only for owners with an
   active meeting automation: by the reconciler for the planning horizon plus the longest lead time,
   by activation and saving for the same window, and by the run before it wakes (meetings from its
   time to the longest lead after it). Calendar off or not connected means no meetings; a failure or
   time-out means "unavailable".
3. On waking, a run is skipped with `meeting_changed` when no meeting starts its lead time later, and
   with `calendar_unavailable` when the calendar could not be read, so a run never acts on a meeting
   it could not confirm.
4. The estimate is the number of distinct meeting starts in the next 30 days, as for deadlines
   (ADR-114); when the calendar cannot be read it is the upper bound of one an hour (720).
5. Meeting text (titles, descriptions) does not reach the action: the run knows only the start time.

**Consequences.** A meeting added after the last check, starting before the next one, gets no run;
checks happen hourly while Sage is in use and at least at the daily cron. The editor states this and
that Calendar must be connected.

## ADR-116: GitHub activity event trigger (task 9.1l, AUT-1)

**Status.** Accepted, 2026-12-13. Refines ADR-113 points 1, 3 and 4 for `github_activity`.

**Context.** GitHub reaches Sage through signed webhooks for the repositories the owner chose, and
only three kinds are kept (pull request or issue opened, failed check, ADR-057). A busy repository
can send many events an hour.

**Decision.**

1. `github_activity` has no lead time. When a webhook delivery is recorded as new for an owner, the
   same transaction queues a run for each of their active GitHub automations, keyed by the start of
   the arrival's hour, so an automation runs at most once an hour and a repeated delivery adds
   nothing. The run starts at once.
2. The reconciler never plans these runs, and a run is not checked again on waking beyond the
   automation still being active with the same trigger type.
3. The estimate is the number of distinct hours with a recorded GitHub event in the last 30 days.
4. The event's title and repository do not reach the action; the run knows only that something
   arrived. Reading the events is left to the owner or to tools with their own checks.

**Consequences.** A burst of events in one hour gives one run. Events from repositories the owner did
not choose never start anything, because they are never recorded for that owner.

## ADR-117: Important mail event trigger (task 9.1l, AUT-1)

**Status.** Accepted, 2026-12-13. Refines ADR-113 points 3 and 4 for `important_mail`.

**Context.** Gmail has no push channel Sage can use on the free hosting plan, and Sage stores no mail:
it is read on demand (ADR-058). ADR-113 asked for a run "when the mail read stores a new item", but
there is no stored item to key on. "Important" needs a rule the owner can predict.

**Decision.**

1. Important mail is a message from a person that waits for the owner's reply: the needs-reply rule
   (in the inbox, not automated or a mailing list, the latest in its thread, not answered by the
   owner, within 14 days). No other mail starts anything.
2. The reconciler (each hour while Sage is in use, and the daily cron) reads the needs-reply list,
   outside any transaction and with a 10 s limit, only for owners with an active `important_mail`
   automation. Only arrival instants leave the read; no sender, subject or text.
3. Each automation queues one run per hour that had important mail arriving at or after its
   `updated_at` (when it was last changed or switched on), keyed by the start of that hour, so a
   repeated read adds nothing and mail from before activation never starts a run. The run starts at
   once and is not checked again on waking (as ADR-116).
4. The estimate reads the same list when the automation is shown: distinct hours with important mail
   in the 14 days, scaled to 30 days, capped at 720; 720 when Gmail cannot be read. Gmail switched off
   or not connected reads as no mail.

**Consequences.** A run can start up to a day after the message arrives if Sage is not opened. Mail
the owner answered before the next read starts nothing. A failed run bumps `updated_at`, so mail that
arrived earlier in that hour and was not yet read may be missed; accepted for release 1. With real
Gmail push (a later release) the read can move to the arrival.

## ADR-118: "If" conditions on automations (task 9.1l, AUT-2)

**Status.** Accepted, 2026-12-13. Refines ADR-113 point 5 for conditions; required permissions follow
in their own slice.

**Context.** AUT-2 asks for optional conditions in the editor's "If" section (design 04 section 15).
ADR-113 said they are stored with the definition and checked when a run wakes, but not which
conditions there are or how they combine.

**Decision.**

1. The "If" conditions are the same three checks as condition triggers (`project_inactive` with 1 to 90
   days, `task_overdue`, `repeated_failure`), so each has one meaning and one query. They are stored
   in a new `conditions` column (migration 0050, a JSON array of at most 3, checked by the database
   and the contract) and default to none.
2. Every condition must hold (AND). There is no OR or negation in release 1; it keeps the preview
   ("Runs only if a task is overdue and …") exact.
3. Only planned runs check them, when they wake, in the owner's transaction. A run whose condition
   does not hold is skipped with `condition_not_met`; it is not a failure and never counts towards the
   auto-pause. A stored list that breaks the contract skips the run with `invalid_conditions`. Run now
   and Retry are the owner's explicit request and act whatever the conditions say (like ADR-046).
4. An edit that leaves out `conditions` keeps them; the editor always sends the full list.

**Consequences.** A condition can hold at planning time and not at waking time (or the reverse); the
waking check is the one that counts, so the Runs tab shows each skip with its reason.

## ADR-119: Required permissions on automations (task 9.1l, AUT-2)

**Status.** Accepted, 2026-12-13. Completes ADR-113 point 5.

**Context.** AUT-2 asks for the permissions an automation needs, shown as a switch list in the
editor's "Then" section (design 04 section 15), and ADR-113 says activation fails while one the
action needs is off. Tool permissions (design 04 section 16) belong to tools the agent calls, not to
what an automation does on a schedule, so they do not answer which automation may read mail.

**Decision.**

1. Six permissions, each in the owner's words: Read your mail, Read your calendar, Read activity in
   your GitHub repositories, Read web pages, Create tasks, Save reports in Knowledge. What an
   automation needs is derived in code from its trigger and action (`requiredPermissions` in
   `src/contracts/automation-permissions.ts`): important mail needs mail, upcoming meeting needs
   the calendar, GitHub activity needs GitHub, Create task needs tasks, a daily briefing needs mail
   and calendar, research needs web pages and Knowledge, a price watch needs web pages. Schedules,
   condition triggers, deadlines, "If" conditions and the weekly review read only Sage's own data and
   need none.
2. The owner grants them per automation; the grants are stored in a new `permissions` column
   (migration 0051, a JSON array checked by the database and the contract). A new automation starts
   with none; the editor sends only granted permissions its trigger and action still need.
3. An automation cannot be active while a permission it needs is off: activation (editor or list
   switch) and an edit of an active automation are refused with 409 `permission_required`, whose
   message names each missing permission and is shown as written. To turn one off the owner pauses
   the automation first. The editor checks the same rule before saving, so nothing is saved or asked.
4. Every run checks the grants when it wakes, Run now and Retry included; a run that finds one off
   is skipped with `permission_off` (not a failure, never counted towards the auto-pause).
5. Research monitors and price watches are made from their own screens, where the owner asked for
   them; they are granted what their action needs. Migration 0051 grants every existing automation
   what it needs (the same rule written in SQL, with the owner policies lifted for that one update),
   so nothing that ran before stops.

**Consequences.** A new trigger or action must say what it needs in `requiredPermissions`, or it
needs nothing. The grants are per automation, so turning off mail for one automation does not
affect the daily briefing's own reads or the agent's tools.

## ADR-120: Per-tool permission, retry policy, idempotency and audit setting (task 9.1n, TOOL-1)

**Status.** Accepted, 2026-12-13.

**Context.** TOOL-1 asks every tool to declare its permission, timeout, retry policy, idempotency,
risk and audit settings, and architecture 02 section 7 shows `permission`, `retry` and
`idempotency` in the definition. The retest (9.1 pass 3) found that `defineTool` had none of these:
every tool shared one rule for each.

**Decision.**

1. Four required fields on every tool definition: `permission` (`<area>:<access>`, for example
   `tasks:write`, `mail:act`), `retry` (`{ attempts: 1 | 2 | 3 }`, attempts in total), `idempotency`
   (`required` or `not_needed`) and `audit` (`outcome` or `action`).
2. The declarations must agree with what the tool does, checked when the tool is defined (a
   contradiction throws, so no such tool can be registered): the access is `read` for read tools,
   `act` for tools that act outside Sage (ACT rules) and `write` otherwise; anything that changes
   something needs idempotency; an outside write is tried once (ADR-063: never repeated); a tool that
   acts, writes outside Sage or is sensitive audits `action`.
3. The executor honours the retry policy for calls that failed or timed out (never for invalid
   output, and never for outside writes, which go through the write ledger once). The audit row of
   each call records the permission, the number of tries when more than one, and, for tools that
   audit `action`, the action hash: it ties the row to the exact input and its approval without
   storing the input (which may be mail or private code).
4. Read tools of connected sources (mail, calendar, GitHub, web pages) try twice; the code sandbox,
   task creation and every outside write try once. Tools with egress audit `action`.
5. The owner's permission modes stay per tool ID (design 04 section 16); the permission scope names
   what the tool needs and is recorded, it does not replace the modes.

**Consequences.** Adding a tool means choosing these four values; a wrong combination fails at
start-up and in the unit tests, not in production calls. MCP tools take their access from the
effect the owner chose for them.

## ADR-121: Approval cards say the action in plain words and name who asked (task 9.1n, TOOL-4)

**Status.** Accepted, 2026-12-13.

**Context.** TOOL-4 asks the approval to show action, target, exact input, risk, requester and
expiry. The approvals sheet and Home said "Run gmail.send on gmail.send" (background runs store the
tool ID as the target) and did not say who asked.

**Decision.**

1. The pending list returns `action`, a sentence built on the server from the owner-facing tool
   names already used in Settings (integration and sandbox catalogs, "Create a task" for the chat
   task tool, "Use “name” from a connected MCP server" for MCP tools, "Use a connected tool"
   otherwise), followed by the target in quotes when the request has one other than the tool ID. The
   tool ID is never shown.
2. The list also returns `requester`: the chat whose run made the call (`Chat “title”`, linked to
   the chat) or, for a run with no chat, "A background run" linked to its run detail. The card shows
   "Requested by …" under the action; inside a chat it says "this chat".
3. Automations do not raise approval requests in release 1: their actions run inside the permissions
   the owner granted them (ADR-119), and runs that need approval start from a chat (hand-off) or as
   sub-runs. A requester kind for automations will be added when an automation can start an agent
   run.

**Consequences.** A new tool needs an owner-facing name in its catalog, or its approvals read "Use a
connected tool". The link on the card is 44 px tall on touch screens.

## ADR-122: Provider rate limits wait for the reset (task 9.1o, INT)

**Status.** Accepted, 2026-12-13.

**Context.** PRD INT asks Sage to handle provider rate limits, and architecture 07 says to honour
`Retry-After`. Only the model simulator had a rate-limit outcome: a GitHub or Google limit would
have reached the owner as a generic "unavailable", tools would have tried again at once, and
background work would have failed instead of waiting.

**Decision.**

1. Provider contracts (GitHub, Gmail, Calendar) name a `rate_limited` failure: a `RateLimitError`
   with the seconds until the limit resets. Real adapters classify answers with `rateLimitFrom`: a
   429, or a 403 that carries `Retry-After` or an exhausted quota (`x-ratelimit-remaining: 0`) with
   `x-ratelimit-reset`. `Retry-After` wins; with neither, a minute; never more than a day. The
   simulators can be put under a limit with `withSimulatedRateLimit` for tests.
2. Integration calls answer a limit with 429, `Retry-After` and a message that says when to try
   again in whole minutes ("GitHub is limiting requests. Try again in 15 minutes."). A limit never
   marks the connection as needing reconnecting.
3. The tool executor returns a new outcome, `rate_limited` with `retryAfterSeconds`, and does not
   use the tool's retry policy for it (an immediate retry would be refused again). An outside write
   that was refused by a limit settles as failed in the write ledger, so the same idempotency key
   may run once the limit resets.
4. Background runs stop as `awaiting_quota` with error code `rate_limited` and `resume_at` at the
   reset, keeping the call at the head of the plan; the workflow resumes them then and the same call
   runs again with the same idempotency key. After three waits for one call it counts as a failed
   step and the run revises its plan (ADR-090). Interactive runs tell the model when the owner can
   try again. The run detail and the chat's background notice say a connected service is limiting
   requests and when the step runs again, instead of the model-quota wording.

**Consequences.** Waiting reuses the existing quota wait (no new run status, no migration). An
approval consumed by a call that was then rate limited is used up; the call asks again after the
wait. Each turned-away try is recorded as a tool step, so the run's activity shows the waits.

## ADR-123: Calendar changes always ask; CAL's "configurable" reads as ACT-3 (task 9.1, CAL)

**Status.** Accepted, 2026-12-13.

**Context.** PRD CAL says creating or changing events needs approval "(configurable)", the PRD 03
risk table lists "create calendar event" as an external write that "can be relaxed per tool", and
ADR-059 said so too. The acting rule added later (CR-1, ACT-1 to ACT-3) says every send or external
change needs approval of the exact content and target, and stresses that this cannot be relaxed for
messages. Since then every acting tool, calendar create and update included, has offered only Off and
Ask (`canAllow`), so the retest found the two texts disagree.

**Decision.** Keep the stricter reading: calendar create and update stay acting tools that always ask,
shown as "Always asks" in the Manage sheet. ACT-3 is the newer hard rule, and an event with guests
sends them invitations, which are messages. The owner can still switch each tool off. Offering
Automatic for an event the owner explicitly asked for, in a run that read nothing untrusted, with no
guests, is left to the owner (Blockers) because it loosens a safety rule.

**Why.** Loosening an approval rule unattended is a security trade-off the owner should make.

**Closed** (owner decision CR-3, 2026-12-26): every calendar change always asks; no revisit.

## ADR-124: Issue rankings and documentation drafts are engineering tasks (task 9.1p, ENG)

**Status.** Accepted, 2026-12-13.

**Context.** PRD ENG lists issue prioritization and documentation drafts beside repository analysis,
pull request summaries and change impact. The retest (pass 3) found neither: a general background
run could list issues, but without the checked citations and the "not read" list ENG asks for.

**Decision.** Two more engineering tasks on a chosen repository, through the same endpoint, budget
and checks as ADR-070. (1) "Prioritize open issues" (`issues`) reads the open issues, newest first,
at most 30, each body cut to 2,000 characters within the 40,000 character budget, and no files.
Each issue goes to the model in its own delimited `issue` tag (number and title as attributes).
Findings cite an issue number instead of a file and line (the finding contract is now a union);
a finding whose issue was not read, or that cites a file, is dropped and counted. Issues left out or
cut short are listed as "#number" under "not read". (2) "Draft documentation" (`docs`) reads what an
analysis reads; the draft is the answer's summary (Markdown, up to 8,000 characters, 4,000 output
tokens, shown with its line breaks) and the findings are the draft's key statements, each citing a
file and line that was read. Both are tool-free and sensitive like every engineering request, and
both have recorded evaluation cases (citation and injection).

**Alternatives.** Giving issue ranking the GitHub tools in a loop (no reliable record of what was
read); reading the files an issue names (more reads on the free quota for little gain in a ranking).

**Revisit** when repositories have more than 30 open issues in practice: rank by label or reactions
before reading, or read in more than one chunk.

## ADR-125: Touch targets follow the pointer, not the width; a screen sweep checks them (task 9.2)

**Status.** Accepted, 2026-12-13.

**Context.** Design 06 asks for 44 × 44 px targets "on touch devices" and for every screen to be
checked at every target width. Controls mixed two rules: some grew to 44 px on coarse pointers, others
only below the `sm` width, so a landscape phone or a tablet (touch, but wider than 640 px) got 25 to
32 px controls. Icon buttons in the top bar shrank to 28 px wide on small phones, switches were
32 × 18 px everywhere, segmented and tab items had no minimum width, and `size-11` / `h-11` resolve to
about 39 px in this token scale, not 44 px.

**Decision.** Touch sizing keys on `@media (pointer: coarse)`, written as a `coarse:` variant, with a
`tap` spacing token (44 px): `coarse:min-h-tap`. Buttons get a 44 px minimum width and height on
touch; a switch keeps its visible track and its button grows to 44 px around it; back links are one
`BackLink` component (design 02, Breadcrumb). The three focus-ring utilities become one `focus-ring`
utility, which also keeps the client bundle inside its budget. A new end-to-end sweep visits every
screen (with a project, task, memory and automation) at the ten widths of design 06 in both themes:
no sideways page scroll at any width, and on touch widths every control is at least 44 × 44 px
(a checkbox counts its label; inline links in sentences are exempt, WCAG 2.5.8).

**Alternatives.** Keeping width breakpoints (fails tablets and landscape phones); invisible hit-area
pseudo-elements on every control (the sweep could not measure them, and they overlap neighbours).

**Revisit** if a desktop with a touch screen reports coarse and the denser desktop layout is wanted.

## ADR-126: Toasts render inside the open modal dialog; failed saves offer Retry (task 9.2)

**Context.** Dialogs and sheets use the native `<dialog>` with `showModal()`, which makes the rest of
the page inert. Toasts rendered at the end of the page, so a toast raised while the Manage sheet or a
dialog was open (a failed save, a failed check) was drawn behind the sheet's backdrop and its buttons
could not be clicked or focused. A popover in the top layer does not help: it is inert too while a
modal dialog is open. The integrations audit (F12) also asked for Retry on failed toasts.

**Decision.** The toast region renders through a portal into the topmost open modal dialog while one
is open (found by watching `open` attributes), and in place otherwise. Failed saves, checks,
disconnects and MCP writes on the integrations and settings screens show a short title with a Retry
action that makes the same change again; `useSaveFailureToast` is the shared form for rows that save
at once. The permission option reads "Ask every time", as design 04 section 16 names it.

**Alternatives.** Each dialog rendering its own toast list (every dialog would need to know about
toasts); closing the sheet on failure (loses the owner's place).

**Revisit** if toasts move to a design that is not affected by modal inertness (for example, the
`dialog` elements are replaced).

## ADR-127: The GitHub repository list shows 20 at a time with a find field (task 9.2, F14)

**Context.** The GitHub card on the integrations screen rendered every repository the account can
see. An account with hundreds of repositories made a very long page of access controls (audit F14).

**Decision.** The list keeps the provider's name order and shows the first 20 repositories; "Show N
more of M" adds 20 at a time. When the account sees more than 20, a "Find a repository" field narrows
the list to names that contain the text (any case) and starts again from one page. Chosen
repositories are not moved to the top: a row would jump away right after its access was saved.

**Alternatives.** Server-side paging (the provider call returns the whole list anyway, and access is
checked against it); chosen repositories first (rows move under the pointer after a save).

**Revisit** if accounts with thousands of repositories appear: then page the provider call and search
on the server.

## ADR-128: The on-screen keyboard is measured with the visual viewport (task 9.2)

**Context.** Design 06 asks that the composer and forms stay above the on-screen keyboard. iOS
Safari, and Android Chrome by default, only shrink the visual viewport when the keyboard opens, so
the phone bottom bar and the chat composer, docked to the bottom of the page, ended up behind it.

**Decision.** The viewport meta sets `interactive-widget=resizes-content`, so Android Chrome shrinks
the page itself. Elsewhere the shell listens to `visualViewport` and sets `--keyboard-inset` (the
covered height in px, 0 below 120 px, which are browser bars) and `data-keyboard="open"` on the root.
The `keyboard:` variant hides the bottom bar and docks the composer at the inset. Forms inside
dialogs and pages scroll the focused field into view on their own. Headless browsers have no
on-screen keyboard, so the end-to-end test replaces `visualViewport` with a stand-in that shrinks
the same way; checks on real phones remain a deployment item (design 06, section 6).

**Alternatives.** Only the viewport meta (Safari ignores it); moving the composer with JavaScript
positions (more work per frame, jumpy while scrolling).

**Revisit** if Safari supports `interactive-widget` or the virtual keyboard API.

## ADR-129: Approved screenshots stay on the machine that approved them (task 9.2)

**Context.** Design 06 (section 5) compares every width in both themes against the previous approved
images. The repository is public and screenshots are kept out of it, and text renders differently
from one machine to the next (fonts, hinting, GPU), so images approved on one machine fail on
another and cannot be checked in CI without a pinned rendering container.

**Decision.** `pnpm test:visual` (its own Playwright config, `tests/visual`) photographs the 21
screens of the screen sweep at all twelve sizes in light and dark (504 images) and compares each with
the approved image in `.visual-baseline/` (ignored by git; `VISUAL_BASELINE_DIR` moves it).
`pnpm test:visual:approve` records or replaces them after a person has looked at the change. The run
starts from an empty test database, a seed step adds the same synthetic project, task, memory and
automation, and every test reuses the seed step's one session, so lists are identical between runs.
Times are masked and drawn in a fixed-width box only while the photograph is taken, so "just now"
versus "3 min ago" cannot reflow the text beside them. Animations are off and up to 0.1% of pixels
may differ. CI does not run it.

**Alternatives.** Checked-in baselines with a pinned Docker renderer (screenshots in the public repo,
and Docker cannot start containers in the cloud build environment); a hosted visual review service
(paid, sends screenshots out).

**Revisit** if CI gets a pinned rendering container whose images can be kept outside the repository.

## ADR-130: Chat tools get their own switch list in Settings (task 9.2, carried from 9.1f)

**Context.** CHAT-6 shows an approval card in the conversation when a chat tool call is set to ask
first (ADR-101), but the owner could only choose that mode for integration, sandbox and browser
tools. The one chat tool, `tasks.create`, follows its risk (internal write, so automatic) unless a
permission row exists, so the card was reachable only through the database.

**Decision.** Settings gets a "Chat" section with a "Chat tools" card that lists the chat tool catalog
(`CHAT_TOOL_CATALOG`, today "Create tasks you ask for") with Off / Ask every time / Automatic, read
and changed through `GET /api/v1/settings/chat-tools` and `PUT /api/v1/settings/chat-tools/{toolId}`.
Both tool lists in Settings use one shared server helper (`toolSwitchesResponse`,
`setToolSwitchResponse` in the tools module: origin check, rate limit, catalog lookup, audited
change) and one card component, so the sandbox list keeps its behaviour and bucket. A unit test keeps
the catalog equal to the tool definitions. Off makes a reply's task call end as "refused" with the
existing "switched off" text; the model is still offered the tool, so it can say why nothing was
created.

**Alternatives.** Adding `tasks.create` to the code and browser tools card (that card is about
background work, and its copy would be wrong); a per-conversation switch (more places to look for
one setting).

**Revisit** when chat gets more tools: each joins `CHAT_TOOL_CATALOG`.

## ADR-131: Webhook replays dropped by body hash, deliveries rate limited before the signature check, 7-day retention (task 9.3, carried from 5.7 S1 and B10)

**Context.** GitHub signs the body of a delivery but not the `X-GitHub-Delivery` header, so anyone
who captured one signed delivery could resend it with fresh delivery IDs and start the owner's GitHub
automations again. The signature check ran before any limit, so a flood of forged requests cost one
HMAC each with no ceiling. Architecture 03 keeps webhook data 7 days, but nothing deleted it.

**Decision.** (1) `webhook_events` gets `body_hash` (SHA-256 of the signed body, hex) with a unique
constraint per owner and source next to the delivery-ID one; the insert uses `on conflict do
nothing`, so a repeated delivery ID and a replayed body are both answered "duplicate" and queue no
runs. Rows from before migration 0053 have no hash. (2) Every delivery first counts against one
fixed-window bucket, `webhook:github`, 300 a minute across all callers, before the signature is
checked; past it the answer is the shared 429. (3) The daily cron deletes each owner's events
received more than 7 days ago (`pruneWebhookEventsForOwners`, per owner under row-level security);
one owner's failure is logged and never stops planning.

**Alternatives.** A per-address limit (the address is not trusted behind the platform proxy and
GitHub sends from many addresses); checking an event timestamp in the payload (not every event has
one); keeping raw payloads to compare (more untrusted text stored).

**Revisit** when the real GitHub App adapter is added: GitHub's own redelivery of a failed delivery
resends the same body and is correctly a duplicate; raise the per-minute limit if real traffic on
the chosen repositories comes near it.

## ADR-132: A sub-run's iterations and tool calls count against its parent (task 9.3, carried from 8.5)

**Context.** A delegating run hands a sub-run limits cut from what it has left (ADR-085), but when
the sub-run's report came back the parent's counters moved by one tool call only. The parent could
then go on to spend its whole remainder again, so one delegation could nearly double a run's model
calls and tool calls.

**Decision.** The sub-run's report carries what it used (`spent`: its iteration and tool-call
counts from its last checkpoint). The loop's port may return this as `SubRunEnded`, an ordinary
"ok" outcome plus `spent`, and the loop adds both numbers to the parent's counters when it records
the delegate call. Limits are then checked on the totals, so parent and sub-run together stay within
the parent's limits. An unreadable sub-run state charges nothing (its use cannot be known); that
case is already reported to the parent as a failed sub-run.

**Alternatives.** Re-reading the sub-run in the parent's limit checks (two places to keep in step);
charging the sub-run's full limits whatever it used (punishes a short sub-run).

**Revisit** if a run may delegate more than once: the same addition holds for each sub-run.

## ADR-133: Evaluation runs are kept 30 days, and ranking picks each route's run first (task 9.3, carried from 8.5)

**Context.** Every live evaluation stores one row per case, route and tier, and nothing removed
them, so `eval_results` grew without bound. The ranking query also read every stored result before
choosing each route's latest run.

**Decision.** (1) `latestRunPerRoute` picks, for each route and tier, the newest completed live run
that scored it, reading only the run, route and tier keys of each run through the unique index; the
scores are then read for those runs alone. The ranking read and the retention share this one query,
so they cannot disagree about which run is current. (2) The daily cron deletes evaluation runs
started more than 30 days ago (results go with them by cascade), except any run that is still the
latest completed live run for some route and tier; a route that has not been measured for a while
keeps its last measurement, and ranking never changes because of retention. A failure is logged and
never stops planning.

**Alternatives.** Storing each run's covered routes on `eval_runs` (a migration and a second place
to keep in step); keeping the newest N runs (an unmeasured route could lose its only measurement).

**Revisit** if live evaluations run more often than daily: shorten the period or keep daily
aggregates instead of case rows.

## ADR-134: PKCE on every OAuth flow, with the verifier derived from the signed state (task 9.3, S2 carried from 5.7)

**Context.** Sign-in and the integration connect flows protect the callback with a signed state in a
cookie (login CSRF), but an authorization code that leaked (a referrer, a log, a proxy) could
still be injected into another browser's own sign-in or connect flow and redeemed there. PKCE
(RFC 7636) binds each code to a secret only the server that asked for it can produce, and the
real adapters need it in the contract before they are written.

**Decision.** The consent request carries an S256 `code_challenge`, and the code exchange carries the
`code_verifier`. The verifier is not stored: it is an HMAC of the state under the server's session
secret (`pkceVerifierFor`, 43 base64url characters). The state travels in the URL and the cookie,
but without the secret nobody can compute the verifier, and the callback already checks that the
state is ours, fresh and matches the cookie before deriving it. `IntegrationOAuth.authorizationUrl`
takes `codeChallenge`, `exchangeCode` takes `codeVerifier`, and `GithubProvider.exchangeCode` takes
`{ code, codeVerifier }`; the real GitHub sign-in URL sends `code_challenge` and
`code_challenge_method=S256`. The integration simulator puts the challenge in the code it issues
(so a callback served by another route bundle can check it), accepts each such code once and only
with the matching verifier; the bare test codes (`sim-ok`, `sim-partial`) stay as a shortcut for
tests that connect without a browser.

**Alternatives.** A random verifier stored in a second cookie or a table (more state to expire and
clean); `plain` challenges (no protection if the URL leaks).

**Revisit** when the real adapters are added: send the verifier in the token request body, and if a
provider refuses PKCE for confidential clients, keep the parameter and record the exception here.

## ADR-135: The owner switches delegation like any background tool (task 9.3, carried from 8.5)

**Context.** `agent.delegate` (ADR-085) runs outside the tool executor, so the owner's tool modes
never reached it: TOOL-3 asks for an application-side permission check on every call, and the owner
had no way to turn delegation off or to be asked first.

**Decision.** The delegate tool is an entry of the Settings "Background tools" list (renamed from
"Code and browser tools"), risk read, not acting, so it defaults to automatic like the other read
tools. Off: a run is not offered the tool, unless it already started a sub-run (its waiting call
must still resolve), and a delegate call that arrives anyway is refused (`tool_off`) before a
sub-run starts. Ask every time: before a sub-run starts, the call's validated input is hashed with
the tool ID and version, and a matching approval is consumed in the same transaction that starts
the sub-run; without one, the run asks through the same approval path as executor tools
(`needs_approval`, an approval card, the run waits; a rejection lets the run go on without a
sub-run). The mode is read only when a sub-run would start, so a run that already delegated reads
its report whatever the mode is now.

**Alternatives.** Routing delegation through the executor (it would need the sub-run wait states
in the executor's outcome type for one tool); a separate Settings card (one more card for one switch).

**Revisit** if a run may delegate more than once, or if delegation gains a write-capable profile
(then it should not default to automatic).

## ADR-136: Sign-in rate limits per client address (task 9.3, security review)

**Context.** The public sign-in start and callback routes spent one shared bucket (30 a minute). The
whole-code-base security review showed that anyone could spend it with a script and keep the owner
from signing in for as long as the script ran.

**Decision.** Each client gets its own bucket, keyed by `clientAddress(request)`: `x-real-ip`, else
the first `x-forwarded-for` entry (both set by the deployment platform), cut to 64 characters and
accepted only as hex digits, dots and colons; anything else, and local runs without the headers, share
the key `unknown`. The address only picks a bucket and is never logged or trusted for anything else.

**Alternatives.** Keeping a global ceiling as well (it would bring the lockout back); limiting only the
callback after the state check (the start route would then have no limit at all).

**Revisit** if the deployment moves behind a proxy that does not overwrite `x-forwarded-for`: then
the first entry is the caller's own claim and only the proxy-set header may be used.

## ADR-137: Recent sign-in for permission and key changes (task 9.3, security review)

**Context.** Security 6 asks for a recent sign-in before export, deletion, key and permission
changes. ADR-097 applied it to export and deletion only; the whole-code-base review listed the other
changes: tool modes, MCP servers and their tool reviews, GitHub repository grants, browser sites, the
autonomy level, and connecting or disconnecting an account.

**Decision.** Those write routes resolve the owner with `recentOwnerOf` (same 15-minute rule and 403
`reauth_required` as ADR-097): integration tool permissions, disconnect, MCP server add and remove,
MCP tool review, chat, code and browser tool modes, browser sites, GitHub repository access and the
profile (autonomy level). Reads, MCP refresh (a changed tool still needs a review) and work such as
automations stay on the ordinary session. Connecting is a page navigation, so a stale sign-in is
redirected to sign in again and come back to Integrations (`recentOwnerOrSignIn`) instead of seeing
an error body. On the client, `apiFetch` raises an event for a `reauth_required` reply and the shell
shows one "Sign in again" dialog ("Nothing was changed"); signing in returns to Settings or
Integrations, the new allowlisted targets beside `settings-data` (moved to `contracts/reauth.ts`).
The Data cards keep their own notice and turn the dialog off. Disconnecting and removing an MCP
server also ask, because both delete stored keys. The total client bundle budget rises to 424 KB for
the dialog.

**Alternatives.** A notice in every card (about ten cards to change, and a new card could forget it);
checking inside each endpoint function (the rule belongs to the request, and one route list is easier
to review); exempting disconnect so access can be cut quickly (signing in again takes seconds, and the
session list can revoke a stolen session without it).

**Revisit** if passkeys arrive: a passkey check in the dialog could replace the full sign-in.

## ADR-138: A byte cap on JSON request bodies (task 9.3, security review)

**Context.** Endpoints read JSON with `request.json()`, which buffers the whole body before parsing;
the security review asked for a cap like the one forms and text already had.

**Decision.** `readJsonBody(request)` reads at most `MAX_JSON_BYTES` (1 MB) through the streaming
counter of `readLimitedText` (a false or missing Content-Length is cut off at the limit) and returns
undefined for an empty or broken body, so each endpoint's schema answers as before. Past the cap the
reply is the usual 400 "That request is too large." A `no-restricted-syntax` rule refuses
`request.json()`, `.text()`, `.formData()`, `.arrayBuffer()` and `.blob()` everywhere. Files keep
using `readLimitedForm` with their own limits.

**Alternatives.** A platform body limit only (not present for route handlers in local runs and
tests); per-endpoint caps (about 30 numbers to keep right for bodies that are all small).

## ADR-139: Write limits on conversations, approval decisions and account deletion (task 9.3, security review)

**Context.** Security section 7 asks for per-owner limits on writes. The whole-code-base review found
three write paths without one: creating, renaming, archiving and deleting conversations, recording an
approval decision, and deleting the account.

**Decision.** Each gets a fixed ten-minute bucket per owner on the shared `rate_limit_buckets` table:
conversation writes 600 (the same as task writes), approval decisions 300, account deletion 5. The
deletion bucket counts after the recent sign-in check but before the typed confirmation is read, so
guessing at the confirmation is limited too. Past a limit the reply is the shared 429 with
Retry-After. Sending messages already had its own limits and is unchanged.

**Alternatives.** One shared write bucket for the whole app (a busy chat could then block approvals);
lower limits (the owner can archive or decide many items in a row by hand).

**Revisit** if bulk actions on chats or approvals are added: they should count once per request.

## ADR-140: Nonce content security policy, report-only first (task 9.3, security review)

**Context.** Security section 8 and ADR-008 ask for a nonce-based policy, introduced in report-only
mode and enforced after a production-build check, plus a restrictive permissions policy. The
whole-code-base review found only the static `frame-ancestors`, `base-uri`, `object-src` and
`form-action` header: nothing stopped injected script or markup from loading or sending data.

**Decision.** `src/proxy.ts` gives every page request a fresh 128-bit nonce and sends
`pagePolicy` (`content-security.ts`) as `Content-Security-Policy-Report-Only` on the request (the
framework puts the nonce on its scripts) and on the response: scripts only with the nonce and
`'strict-dynamic'`, everything else from the app's own origin, style attributes allowed (React
writes them), no frames or objects. API routes, static files and prefetches skip the proxy; the
static header in `next.config.ts` stays enforced for every response, now with a `Permissions-Policy`
that turns off camera, microphone, location, payment, USB and screen capture. Two changes keep the
policy clean: zod runs without its `new Function` probe (`jitless`, set in
`instrumentation-client.ts`), and the 404 page (design 04 section 23, built now) renders per request
so its scripts carry the nonce. An end-to-end test visits every screen, the sign-in page and a
missing page on a production build and fails on any reported violation or a served script without
the nonce.

**Alternatives.** Enforcing at once (any missed case would break a screen with no warning first);
hashes instead of nonces (the framework's inline scripts change per page); `'unsafe-inline'` for
scripts (no protection).

**Revisit** after report-only has run cleanly: switch `CSP_HEADER` to `Content-Security-Policy`.

## ADR-141: Approval cards name the untrusted content read (task 9.3, hostile-content suite)

**Context.** Security section 4 says the approval card shows the exact inputs and the untrusted
sources read. The card had a slot for them, but no approval ever filled it, so an owner approving
an action from a run that had read hostile mail saw no warning.

**Decision.** The run state keeps `untrustedReads`: each tool whose untrusted output the run read,
once, in the order first read, at most 20 (older checkpoints parse with an empty list; a sub-run
starts with its parent's). The loop hands the list to the executor port, and the request stores it
as tool IDs in `approval_requests.untrusted_sources` (migration 0054, at most 20). A chat reply is
tainted only by the documents it was given, so its requests store `knowledge.search` when it read
any. Lists and chat blocks turn the IDs into plain words by tool family (`untrustedSourceLabels`:
Email, Web pages, GitHub content, Code output and so on), so the card never shows a tool ID. The
list is a snapshot of what was read when the run asked.

**Alternatives.** Reading the run's checkpoint when listing approvals (chat runs keep no
checkpoint, and the list could change after the owner saw it); storing labels (the words could
not change later).

**Revisit** when guard-model screening (security 4, rule 7) exists: a flagged source should say so
on the card.

## ADR-142: Guard-tier screening of untrusted tool results (task 9.3, security 4 rule 7)

**Context.** Security section 4 rule 7 says a guard model flags likely injection, as a signal and
not a barrier. The `guard` tier existed in the route table, but nothing called it, and ADR-141 left
the approval card without a way to say a source looked hostile.

**Decision.** In background agent runs, every untrusted tool result is screened once on the guard
tier (`screenUntrusted`), through the same router as every other call, so the run's data class
decides which provider may see it and the call is recorded as a model step with its tokens. The
data goes in the user message inside `<untrusted_data>` with `<` escaped; the system prompt holds
only the instruction to answer `flagged` or `clean`. Long results are screened by their first and
last 8,000 characters. The answer is read from its first word (`flagged`, `injection`, `malicious`,
`jailbreak`, `unsafe` flag; `clean`, `benign`, `safe` pass); anything else, a failure, a missing
route or no quota counts as unscreened, and the run goes on. A flagged result (1) gets a short note
after the delimited data telling the model to treat it only as data, and (2) is remembered in the
run state as `flaggedReads` (at most 20, inherited by sub-runs). An approval request stores them in
`approval_requests.flagged_sources` (migration 0055), and the card marks those sources "Flagged"
with the line "Screening found text that may try to steer Sage. Check this action closely."
Approve stays enabled: every other control (taint, egress approval, delimiting, isolated reading,
memory rules) applies whether or not screening flags anything. The simulated guard answers
guard-tier requests from a fixed list of common injection phrases, without using a scripted step.

**Alternatives.** Blocking flagged content (rule 7 forbids treating it as a barrier, and a false
positive would stop honest work); screening chat document passages on every reply (adds a model
call before each answer; chat runs already cannot act without a card, and documents are delimited
and read with no tools); a separate table of screening results (the run state already holds what
an approval needs).

**Revisit** when real keys exist: confirm the guard model's actual output format on Groq (a
prompt-guard model may answer with a label or a score) and adjust `guardVerdict`; consider
screening documents once at ingest and showing the flag on the document.

## ADR-143: Content security policy enforced (task 9.3, ADR-140 revisit)

**Context.** ADR-140 introduced the nonce policy in report-only mode, to be enforced after a clean
production-build check. Since then the policy test has visited every screen, the sign-in page and a
missing page on each run with no reported violation, and every served script carried the nonce.

**Decision.** `CSP_HEADER` is now `Content-Security-Policy`: the browser blocks scripts without this
request's nonce, inline styles without it, and loads from any other origin. The policy itself is
unchanged. The enforced header was checked by the full end-to-end suite on a production build
(desktop and Pixel 7), so every flow, not only page loads, runs under it; the policy test now also
checks that no report-only header is left. The static header in `next.config.ts` stays: a page
answer carries both policies and the browser applies each, which only adds restrictions.

**Alternatives.** Keeping report-only until a real deployment sends reports (there is no report
endpoint and no deployment in release 1, so nothing would ever be learned); adding a report
endpoint (more surface for little gain at one owner).

**Revisit** if a new library injects inline scripts or styles: give it the nonce rather than
loosening the policy.

## ADR-144: Database outages answer 503 and show the error page (task 9.4)

**Context.** Architecture 07 section 4 says dependent work is rejected with 503 while the database is
unavailable. Failure injection showed that an unreachable database (refused or dropped
connection, too many connections, server shutting down) fell through to a generic 500, the
driver waited up to 30 seconds to connect, and a signed-in page sent the owner to sign-in as if
their session had ended. There was also no Error page from design 04 section 23.

**Decision.** `toApiError` maps socket and driver connection codes and server SQLSTATEs of class
08, 53300 and 57P01 to 57P03 to 503 `unavailable` with `Retry-After: 5`, without details. The
client connects with a 10 second timeout. The page guard redirects only a real 401 to sign-in;
any other failure is logged as `page.failed` with a fresh reference and goes to `/error`, a
server-rendered page with no client code (the bundle budget had no room for a client error
boundary, task 9.5). Its "Try again" returns to the failed page: the proxy forwards the page path
in `x-sage-page-path` (replacing any incoming value) and `safeReturnPath` keeps only same-site
paths, so the parameter cannot send the owner to another site. The reference is the logged ID,
not a framework digest, so it can be found in the logs.

**Alternatives.** A client `error.tsx` boundary (adds about 0.6 KB to every route, over the
budget); rendering the error inside the layout (each page would need its own handling).

**Revisit** when task 9.5 frees bundle room: a client boundary could also catch failures in pages
that query after the guard (they currently show the framework's default error screen).

## ADR-145: Schemas use zod/mini; overlays stay in the shell chunk (task 9.5, ADR-068 revisit)

**Decision.** Every schema, in contracts, server and interface, is written with `zod/mini`
(functional forms: `z.optional(x)`, `x.check(z.maxLength(n))`, `z.partial(schema)`), imported as
`import * as z from "zod/mini"`. The classic `zod` build cannot be tree-shaken and put 31.3 KB of
gzip JavaScript into the shell chunk of every route; with `zod/mini` the same contracts cost about
19 KB. First-load JavaScript of the heaviest route went from 214.9 KB to about 207 KB, the total from
423.7 KB to about 414 KB, and the per-route ceiling in `scripts/check-bundle.mjs` drops to match.
One schema language everywhere keeps contracts shared between the API and the interface (axiom
security: validate at every trust boundary with the same schema).

`zod/mini` has no English message locale. No server response carries zod's wording (errors name
fields only), and the interface shows a schema message only in Settings > Profile, where every
check now states its own message.

**Measured and not taken.** Loading quick capture, shortcut help and the approvals and notifications
sheets on first open saved 7 KB per route but added 93 KB to the total: Turbopack then copies the
modules they share with screens (feature API modules, dialogs) into each screen's chunk instead of
the one shell chunk.

**Known gap.** The target of 170 KB stays out of reach for now: the framework's own root chunks
(React and Next.js) are 129 KB of it, the shell about 55 KB. Further work in 9.5: trim shell client
code and the heaviest screens.

**Alternatives.** Hand-written validators on the client (two schema languages to keep in step);
skipping validation of the API's own answers on the client (breaks the boundary rule).

**Revisit** if a later zod or Turbopack release shrinks the classic build or deduplicates shared
lazy modules.

## ADR-146: Throttled mobile lab test; screens get their first data from the server (task 9.5)

**Decision.** `pnpm perf-mobile <url>` (`scripts/perf-mobile.ts`) is the throttled mid-range mobile
lab test of PRD 04: each main screen opens cold on a Pixel 7 profile with the throttling Lighthouse
applies to its mobile run (4x CPU, 562.5 ms request latency, 1.44 Mbps down, 675 kbps up) and
reports LCP, CLS and INP (a tap that opens and closes the command palette) against 2.5 s, 0.1 and
200 ms. It runs against a production build with test sign-in on, like `pnpm load-test`; it is not a
CI step, because shared CI machines make throttled timings noisy.

The first run found two causes. (1) Screens that load their data in the browser paint their
largest element only after the JavaScript, hydration and one API round trip: LCP about 3.7 to 4.4 s
on seven screens, against 1.6 s on Home, whose heading is server-rendered. Architecture 05
section 4 already says server components load initial data, so screens now do: the page runs the
same endpoint function its API route runs (`initialData` in `src/server/platform/http`), validates
the body with the interface's own schema, and hands it to the screen, whose `useInitialLoad` starts
from it and skips the first browser request. Any failure on the server is logged and the screen
loads in the browser as before, with its own loading and error states. `requirePageSession` is
wrapped in React `cache`, so the layout and the page share one session check. Projects is the
first screens on this path (Projects LCP 3.7 to 1.6 s; Knowledge); the others follow in 9.5.
Text that depends on the browser (its locale, time zone or clock: "3 days ago", short dates) now
renders after hydration (`useHydrated`), because the server cannot produce the same words and a
mismatch makes React discard the server's HTML; an end-to-end test opens these screens with a
different time zone and language and expects no hydration error. (2) Settings shifted by
0.38 when the profile form replaced a 64 px placeholder; it now has a layout-matched skeleton
(CLS 0.001). Geist Mono is no longer preloaded on every route (70 KB that competed with the
route's JavaScript; it sets only code, IDs and table numbers); LCP fell by about 0.6 s on the
browser-loaded screens.

**Alternatives.** Preloading the first API request with `<link rel="preload" as="fetch">` (saves
one round trip, still waits for hydration, about 3.1 s); server-rendering whole screens without the
client loader (loses the shared loading, refresh and error states).

## ADR-147: Server first data for Tasks, Memory, project detail and Chat; Activity stays in the browser (task 9.5)

**Decision.** The ADR-146 path now covers Tasks (Inbox without filters), Memory (active memories and
the review count, so the "waiting for review" banner no longer pushes the list down), project detail
(the whole project, any tab) and the chat conversation list on `/chat` and `/chat/[id]`.
`useInitialLoad` takes the same debounce and visibility options as `useLoad`, so debounced and
hideable surfaces can start from server data. Calendar dates on these screens use `useDayFormat`:
the date as written (2027-03-12) before hydration, the browser-locale wording after, which keeps
the server's HTML and avoids an empty heading; relative times ("3 days ago") and chat row dates
appear after hydration. The first-load error state is now tested on the review queue, which still
loads in the browser. Activity is not moved: it groups runs by the browser's calendar day and shows
browser-local times, so the server cannot produce the same groups; moving it needs the day grouping
to follow the owner's profile time zone, which is a product change, not a performance fix.

**Alternatives.** Rendering Activity on the server without day groups and adding them after
hydration (a layout shift on every visit); formatting every date in a fixed locale on the server
(differs from the owner's browser language).

## ADR-148: Home loads every section's first data on the server (task 9.5)

**Decision.** The Home page reads each section's first data on the server with the ADR-146 path
(`initialData` with the endpoint function and the same API path its browser loader uses): the
briefing of the requested kind, pending approvals, today's tasks, running work, suggestions,
project health and the latest notifications, in parallel with the heading. Each section starts from
its own answer through `useInitialLoad`; a section whose server read fails gets nothing and loads in
the browser with its own loading and error states, so one failing source still never blanks the
others. Browser-dependent wording on Home appears after hydration: run start times, approval expiry
times, project "Last activity", the briefing's "Made at" time (before that "Made today", or the date
as written) and the empty card's arrival promise ("arrives soon" until the browser's clock is known).
Measured with the throttled Pixel 7 profile on a database with a briefing, 40 tasks due and 8
projects: LCP 4.8 s to 1.6 s, CLS 0.22 to 0.000; the first paint makes no section requests. The
per-section failure test now fails a later browser read (approvals reload when the sheet closes).

**Alternatives.** Loading only the cards above the fold on the server (the rest would still shift
the page on phones, where the cards are stacked); reserving fixed heights for loading cards (the
heights depend on the owner's data, so the shift only moves).

## ADR-149: Activity groups runs by the owner's profile time zone and loads on the server (task 9.5)

**Decision.** Activity's day groups, row times and date filters follow the owner's profile time
zone (the one Home, briefings and daily automations already use), not the browser's. That makes
the groups the same on the server and in the browser, so the All tab's first page without filters
is read on the server with the ADR-146 path (`listRunsResponse` with the browser's own first path)
and rendered with the page. Before hydration days and times are written plainly (2027-03-12, 14:05)
and token counts without separators; after hydration they use the browser's language, still in the
profile zone. A From or To day starts at midnight in the profile zone. Any change of tab or filter
drops the server's page and loads in the browser. When the profile zone cannot be read or is
unknown to the runtime, the screen falls back to the browser's zone and loads in the browser.
`usePagedLoad` takes the optional server page like `useInitialLoad`.

**Alternatives.** Keeping the browser's zone and grouping only after hydration (a layout shift on
every visit, ADR-147); sending the browser's zone in a cookie (wrong on the first visit and after
travel, and two sources of the owner's day).

**Revisit.** If the owner travels often and wants Activity in the zone they are in, offer a choice.

## ADR-150: Backups are a full logical copy sealed with the backup key, restored as the app role (task 9.6)

**Decision.** A backup reads every table and column from the live catalog (so new tables need no
code change) in one repeatable-read snapshot, each owner's rows with that owner set for row-level
security, and writes JSON lines in restore order: a header (format, version, time, last migration,
row counts), then chunks of up to 200 rows of one table and one owner. Values are written by
Postgres (`to_jsonb`) and read back with `jsonb_populate_recordset`, so bytes, vectors, arrays and
times round-trip exactly; generated columns are left out and rebuilt. Tables are ordered by their
foreign keys; rows of a table that refers to itself (task parents, superseded memories, sub-runs)
are ordered parent first. The body is gzip-compressed and sealed with AES-256-GCM under an HKDF key
from `BACKUP_KEY` with a fresh salt and nonce. A restore runs in one transaction as the ordinary
application role: it refuses a target with users in it or without the backup's last migration,
writes only the columns the backup holds (later columns keep defaults), and compares each table's
count before committing. Left out: idempotency keys and rate-limit buckets (short-lived), and the
uploaded files (they stay in the file store; the data export holds them). The whole backup is built
in memory, which suits the free database's 1 GB.

**Alternatives.** `pg_dump` (not available in a hosted function, and a dump restores as a
superuser that bypasses row-level security); reusing the data export (it omits secrets and
embeddings by design, ADR-097, so it is not a restorable copy); one database-wide owner switch for
the restore (needs a role with BYPASSRLS, which the application must never have).

**Revisit.** If the database grows near its quota, stream the backup instead of building it in
memory.

## ADR-151: The daily backup runs from the daily reconciler and keeps one file a UTC day (task 9.6)

**Decision.** The daily reconciler (platform cron, and hourly nudges when the cron is missed) takes
the day's backup (ADR-150) when no backup exists for the current UTC day: it seals the whole
database, stores the archive in the private file store under a random key, and lists it in a new
`backups` table (day, file key, size, row count; unique per day, so two processes store one and the
loser removes its file). Retention then keeps the newest 7 days plus the newest backup of each of the
4 newest weeks that have one (Monday to Sunday, UTC), removing the rows first and the files after, so
no listed backup points at a removed file. `backups` is system data like the quota ledger (no owner,
no row content) and is left out of backups, since its file keys belong to the old store. A failure
logs its cause name only and notifies every owner with the new `backup_failed` type (high priority,
in-app, push and email by default, once a day per day that failed); the next nudge within the hour
tries again. `BACKUP_KEY` is required in production like the other core secrets; without it in
development and tests no backup is taken.

**Alternatives.** A workflow record per backup (the reconciler already runs daily with a missed-cron
fallback, and a backup needs no steps to resume); per-owner archives (Sage has one allowlisted owner,
and system tables such as the quota ledger belong to no owner).

**Revisit.** If Sage ever allows more than one owner, take one archive per owner for downloads.

## ADR-152: The monthly backup download reminder counts from the owner's last download (task 9.6)

**Decision.** Architecture 07 section 7 asks Sage to remind the owner monthly to download a backup.
Each successful "Download backup" records the time in a new nullable `user_settings.backup_downloaded_at`
column (owner data under row-level security, so a restore carries it). After the daily backup, the
daily reconciler counts whole 30-day periods since the last download, or since the account was
created when there was none; from the first period on it sends one `backup_download_due`
notification per period (normal priority, in-app and push by default, email off; dedupe key holds the
starting time and the period number). It reminds only while exactly one owner exists, since downloads
are refused otherwise (ADR-151). A reminder failure is logged by cause name and never fails the
backup.

**Alternatives.** A calendar-month reminder on a fixed day (would nag right after a download made at
the end of the month); a column on `backups` (retention removes the rows, losing the record).

**Revisit.** If Sage ever allows more than one owner, remind each owner about their own archive.

## ADR-153: ENCRYPTION_KEY rotates by version, with one previous key and a re-seal job (task 9.6)

**Decision.** Architecture 06 section 5 asks for a key version so the credential key can rotate.
Configuration now reads `ENCRYPTION_KEY_VERSION` (default 1) and an optional
`ENCRYPTION_KEY_PREVIOUS`, the key of the version just before; the keyring every module builds comes
from one `encryption` setting, so new credentials are sealed with the current version and older ones
still open. The daily reconciler re-seals, owner by owner under row-level security, every
connected-account token and MCP credential whose version is older (`pnpm secrets:reseal` does the same
at once); a value no configured key opens is left untouched and counted, and its integration already
asks for a reconnect. Only counts are logged. Configuration refuses a previous key with version 1, a
previous key equal to the current one, or a short previous key in production. The runbook
(docs/delivery/runbooks.md section 2) covers every secret.

**Alternatives.** A list of all earlier keys (one previous key suffices once the re-seal has run, and
fewer live keys is safer); re-sealing lazily on use (a credential unused for months would keep the old
key alive indefinitely).

**Revisit.** If a key provider with envelope encryption becomes free to use.

## ADR-154: Deleting the account removes every stored backup (task 9.7)

**Decision.** Each daily backup holds the whole database, so after "Delete account" the archives in
the file store would keep the deleted data for up to five weeks (ADR-151 retention). Account deletion
now deletes every `backups` row in the same transaction as the user and then removes the files (best
effort, like stored originals). A remaining owner gets a fresh backup from the next daily run.
Deleting one category leaves the backups: they age out within five weeks, and the runbook says so.

**Alternatives.** Rewriting archives without the owner (an archive is sealed whole and restores
whole); keeping backups after account deletion (contradicts ACC-6's permanent deletion).

**Revisit.** If Sage ever allows more than one owner, take per-owner archives (ADR-151) and remove
only the deleted owner's.

## ADR-155: Signing out is idempotent (task 9.7)

**Decision.** `POST /api/v1/auth/logout` without a live session (expired, revoked, or the account was
just deleted) answers 200 and still clears the session cookie, instead of a 401. The browser's
sign-out clean-up after "Delete account" called it with the session already gone, which logged a 401
in the console. The same-origin check still applies, and a live session is revoked as before.

**Alternatives.** Skipping the server call after account deletion (every other caller of sign-out
would still see 401s for expired sessions).

**Revisit.** Not expected.

## ADR-156: A compact approval card that hides input keeps Approve off (task 9.8)

**Decision.** Home's compact approval cards clamp the input to three lines. When the clamp hides part
of it (measured, and rechecked on resize), the card shows "Show full input" and Approve stays disabled
until the owner expands it, so nothing past the third line (an added recipient, a changed body) can
be approved unseen. Server-rendered compact cards start with Approve off until measured. Reject and
Edit stay available.

**Alternatives.** Sending Approve on Home to the full sheet (an extra step for every short input);
dropping the clamp on Home (design 04 section 3 asks for compact cards).

**Revisit.** Not expected.

**Addendum (bundle).** The measurement and "Show full input" control add 1.2 KB gzip across the
client chunks that carry the card, taking the total to 417.1 KB. The total budget moves from 416 to
418 KB for this safety fix (the per-route ceiling is unchanged at 208 KB). Further audit fixes should
pay for their client code or record their own raise.

## ADR-157: GitHub webhook limits per calling address before the signature check (task 9.8, S2)

**Context.** ADR-131 counted every delivery against one global bucket (300 a minute) before the
signature check. The final security review showed that anyone could fill that bucket with forged
requests and so keep GitHub's real deliveries out for as long as the script ran, the same lockout
ADR-136 removed from sign-in.

**Decision.** Before the signature check each calling address (`clientAddress`, ADR-136) gets its own
bucket, `webhook:github:client:<address>`, 300 a minute. After the check, signed deliveries share one
ceiling, `webhook:github:signed`, 300 a minute, so a replay flood of a captured body still stops early
(replays are also dropped by body hash). A forged flood now only limits its own address.

**Alternatives.** Checking the signature first with no limit (one HMAC per forged request with no
ceiling); allowing only GitHub's published hook address ranges (they change, and need a fetched list).

**Revisit** together with ADR-136 if the deployment moves behind a proxy that does not overwrite
`x-forwarded-for`.

## ADR-158: Handoff memory search outside the chat lock; account deletion revokes grants (task 9.8, B6 and B1)

**Context.** The backend review found that background handoff and plan runs searched memory, which
calls the embedding provider, inside the transaction that locks the conversation (B6), and that
deleting the account removed the stored Google and GitHub credentials without revoking them at the
provider (B1), against architecture 06 section 5 ("revoke at the provider, then delete").

**Decision.** `prepareHandoff` reads the owner message the run will answer and searches memory in its
own transaction; the locked start compares that message with the one it sees and refuses with
`chat_changed` (409) when the chat moved on, starting nothing. Account deletion first calls
`revokeAllAtProviders`, which revokes every connected grant at once, each within the provider
deadline; a provider that cannot be reached never blocks the deletion (as with disconnect), and the
providers left unrevoked are logged by name only.

**Alternatives.** Retrying the handoff on a changed chat (hides a real race from the owner); blocking
account deletion until every provider answers (an outage would keep the owner's data).

**Revisit** if account deletion gains a confirmation screen that can show the owner which providers
still hold a grant.

## ADR-159: An approval's use deadline starts at the decision (task 9.8, B5)

**Context.** An approval request expires 15 minutes after it is asked. The backend review found that
an approval given just before that moment could expire before the woken background run used it (a
queued job or a quota wait), so the owner's approval did nothing and the action was closed.

**Decision.** Approving moves the request's expiry to at least 15 minutes after the decision
(`APPROVAL_USE_WINDOW_MS`), in the same conditional update that records the decision; rejecting
leaves it unchanged. The column keeps one meaning per state: answer-by while pending, use-by once
approved. Consumption, the overdue sweep and the chat cards read the same column, so nothing else
changes, and an approval still runs out and still executes at most once.

**Alternatives.** A separate `use_by` column (a migration and two deadlines to read for one rule);
consuming the approval at decision time (the run, not the decision, must check the exact action).

**Revisit** if background runs can wait longer than the window between waking and using an approval.

## ADR-160: A dead-letter retry reopens the run its work ended (task 9.8, B2)

**Context.** When the last attempt of an agent, research or shopping run's work fails (or its worker
stops), the run itself is marked failed so nothing waits on it. Retrying the dead-letter item then
queued the work again, the work found its run ended, did nothing and succeeded, so the item left the
list and the run stayed failed.

**Decision.** Retrying runs a per-kind `onRetry` hook (`WORKFLOW_RETRY_HANDLERS`) in the same
transaction as the requeue. For these three kinds it reopens the run as queued, from its last
checkpoint, but only when the run failed because its work gave up (`retries_exhausted`, or
`lease_expired` for agent runs). An agent sub-run is never reopened, because its parent has already
gone on without it. A chat's run is not reopened once a newer background run was started from that
chat. When a run cannot be reopened, the retry is a 409 `not_retryable`, the item stays in the list,
and Activity says "This can no longer run again". Other kinds start their work again from their
input, as before.

**Alternatives.** Hiding Retry for these kinds (the architecture asks for a retry); creating a new
run from the old one's request (that loses the checkpoint and the steps already paid for).

**Revisit** if the evaluation run or handed-off kinds need the same treatment (today a retried
evaluation finds its run closed and ends without scoring).

## ADR-161: Daily retention clean-up of operational rows (task 9.8, B3, part 1)

**Context.** Architecture 03 section 5 sets retention for operational data, but nothing removed
rate-limit windows, expired idempotency keys or finished workflow records, so the free database
grew without bound.

**Decision.** The daily reconciler runs `pruneOperationalData`. It removes rate-limit windows one day
after they started (the longest window is an hour) and idempotency keys once they expire. It also
removes succeeded and cancelled workflow records 30 days after they finished, and dead-letter items
after 90 days, so the owner has time to retry them. Queued and running records are never touched.
Owner rows are removed owner by owner under row-level security, and a failure in one part or for
one owner is logged and never stops the rest. Removing an old record frees its subject key. No work
queues the same subject again after 30 days, so nothing finished runs twice.

**Not yet.** Step rows only hold metadata (tool id and outcome), so the "step payloads and tool
results" rule applies to the run's stored state (`agent_runs.state`), which run detail still reads.
Trimming it, rolling usage records up to daily totals after 90 days, and removing audit logs after a
year (that needs a delete policy on an append-only table) come in part 2.

**Revisit** if a kind of work starts re-queuing the same subject after more than 30 days.

## ADR-162: A chat stays tainted once a reply or run in it read untrusted content (task 9.8, S1)

**Context.** Taint was worked out per reply: a turn was tainted only when it read document passages
itself, and a handoff or plan run always started untainted. The words of an earlier tainted reply,
for example a background answer that quoted a hostile email, stay in the chat history. So a later
turn or handoff could act on injected text without the approval that the taint rules require
(security 06).

**Decision.** A chat is tainted once any of its runs is stored with `is_tainted` (`isChatTainted`,
one indexed lookup per send). A tainted chat makes every later reply tainted. Its handoff and plan
runs start tainted, with the untrusted source `chat.history`, which approval cards show as "Earlier
replies in this chat". Taint never clears inside a chat; a new chat starts clean.

**Alternatives.** Marking each message as tainted, and leaving tainted messages out of the history
(a migration, and it changes what the model sees); clearing taint after some turns (the injected
text is still in the history).

**Not covered.** `browser.open_page` accepting model-built addresses on allowed hosts stays open. It
is latent: there is no browser or sandbox in production yet (8.2), and it is recorded for the final
report. Closed by ADR-171.

## ADR-163: Toasts with an action stay until closed; others pause while pointed at (task 9.8, F9)

**Context.** Design 02 gives every toast 5 s, errors excepted. An Undo or Retry toast then gives
the owner 5 s to read it, reach it and act, which fails WCAG 2.2.1 (Timing Adjustable): there was
no way to stop or extend the time. The action is often the only way to undo (for example a task
completed by mistake).

**Decision.** A toast with an action stays until the owner closes it or uses the action, like an
error toast. Other toasts keep 5 s, and the clock stops while the pointer is over the toast or
focus is inside it, then continues with the time that was left. At most three toasts show, so a
newer toast still pushes the oldest out.

**Alternatives.** A longer timer for action toasts (still a time limit); a setting for the toast
time (more settings for a rare need).

**Revisit** if toasts with actions pile up in normal use; then they could leave on navigation.

## ADR-164: Review shortcuts ignore keys behind open dialogs and after G (task 9.8, F10)

**Context.** Memory review acts on A, E, R and S. The handler listened on the window and only
skipped text fields, so pressing R or A while shortcut help or another dialog was open accepted or
rejected the candidate behind it, and "G then E" opened the editor as well as going nowhere.

**Decision.** The review keys do nothing while any `dialog` is open (dialogs and sheets own the
keyboard, as the task screens' `C` key already did) and for the key right after G, the shell's
go-to prefix. Content-editable targets count as typing.

## ADR-165: Error boundaries inside the shell and at the root; project dialogs load on first open (task 9.8, F4)

**Context.** A screen that threw while rendering in the browser left a blank page: there was no
`error.tsx`. Each boundary costs about 0.8 KB on every route's first load (the bundler copies the
fallback into each entry), and the heaviest route (`projects/[id]`, 207.8 KB) had only 0.2 KB left
under its 208 KB ceiling, which is never raised. A custom `global-error.tsx` measured 0.8 KB per
route plus 4.8 KB of total client code (a second copy of router internals).

**Decision.** One fallback component (design 04 section 23 wording; the server's `digest` as
Reference, never the thrown message; focus moves to its heading; Try again calls the framework's
`retry`; Go home is a plain anchor) used by `src/app/(app)/error.tsx`, which keeps the shell, and
by `src/app/error.tsx` for sign-in and onboarding. No custom `global-error.tsx`: the root layout
only writes the document, so the framework's built-in page covers it. To make room, the project
detail's Edit details dialog and Status report sheet load on first open and stay mounted after
(heaviest route 207.8 KB with the boundaries; was 209.3 KB). The total client budget goes from 418
to 422 KB (421.0 KB measured): the lazy chunks and the boundaries add to the total, not to first
loads. A test-only `/dev/error-probe` page (404 unless test sign-in) fails on request for the e2e.

**Revisit** if a root layout failure is ever seen in logs; then add `global-error.tsx`.

## ADR-166: Unsent chat messages and flagged sources on chat cards (task 9.8, F2 and F3)

**Context.** The final frontend audit found that a send that never reached the server said "Your
message is saved" and Retry then asked for a new answer to the previous message (F3), and that chat
approval cards have no `flaggedSources` field while the approvals sheet has one (F2).

**Decision.** F3: the server stores the owner's message inside the reply stream, so when the send
request fails or is refused before the stream starts nothing was stored. The chat then says "Sage
could not send your message. Try again." and Retry removes the local copy and sends the same message
(and edit) again; Retry after any other failure still answers again. F2: no field is added. Chat
replies are never screened (ADR-142: documents are delimited and read without tools, and chat tools
only change Sage itself), so a chat card has no flagged source to show; screening and its "Flagged"
badge stay with background runs, whose cards are in the approvals sheet and on Home.

**Alternatives.** A client-made message id the server stores idempotently (needs a contract change
and buys nothing while the server stores nothing on a refused send); an always-empty
`flaggedSources` on chat cards (dead data in the browser bundle).

**Revisit** if chat replies are ever screened (ADR-142 revisit: screening documents at ingest); then
carry the flags to the chat card.

## ADR-167: Stored theme set before paint by a nonce script; paged chat list (task 9.8, F12 and F13)

**Context.** The final frontend audit found that the stored light or dark choice was applied by the
shell after hydration, so signed-in pages flashed the system theme and the sign-in, onboarding and
error pages never used it (F12), and that the chat list asked for 50 chats with no way to see more
and replaced the list with an error when a later load failed (F13).

**Decision.** F12: the root layout writes one small static inline script in the head that reads the
`sage-theme` key and sets `data-theme` before the body renders. It carries this request's nonce from
the page policy (`policyNonce`, ADR-140 and ADR-143), so the enforced policy stays unchanged, and
`suppressHydrationWarning` on `html` covers only that attribute. The shell's hook still owns
changes. F13: the chat list uses the shared paged loader (`usePagedLoad`, now with a debounce for
search) and `LoadView`: Load more with its own error and Retry, and a failed search, tab change or
refresh keeps the rows under the out-of-date warning (design 05). A refresh after a reply loads the
first page again, which holds the newest chats.

**Alternatives.** A theme cookie read on the server (a server read on every page and a second store
of a browser-only preference); `'unsafe-inline'` or a script hash in the policy (weakens or
complicates ADR-143); infinite scroll for chats (design 05 uses Load more elsewhere).

**Revisit** if the theme becomes a synced profile setting; then render it on the server.

## ADR-168: Bounded history reads for replies, handoffs and summaries (task 9.8, B7)

**Context.** The final backend audit found that each chat reply, each handoff to a background run
and each summary run read every message of the chat (the handoff even read the whole chat view
with usage and approval states), although a reply sends at most the summary and the newest 30
messages, and a summary call reads at most 14,000 characters. Long chats made every send slower
and heavier.

**Decision.** History is read as a window. One query finds the stored summary point (only while the
message it ends at exists) and counts the messages before and after it; a second reads at most the
newest 30 messages after the point (replies and handoffs, whole) or the oldest 100 (summaries, each
cut to 2,000 characters in SQL). The left-out count still covers messages that were not read. The
owner's newest message comes from its own one-row query; a handoff reads only the last two turns.
Whether the chat read a sensitive document still looks at every message: the distinct cited
document ids are taken from the stored citations in SQL, so no message text is loaded. The new
queries live in `conversations/history-repository.ts` and `conversations/context.ts`.

**Alternatives.** Keeping one read and only trimming columns (still grows with the chat); a cached
list of cited documents on the conversation (a second copy to keep right through edit and resend
and category deletion).

**Revisit** if a chat's message count makes the counting query itself slow; then store the counts
with the summary.

## ADR-169: Usage records become daily totals after 90 days (task 9.8, B3, part 2)

**Context.** Architecture 03 section 5 keeps usage records as daily totals after 90 days, but every
model call stayed a row for ever (ADR-161 "Not yet").

**Decision.** The daily clean-up folds, owner by owner and in one transaction, every per-call usage
record of a UTC day that ended at least 90 days ago into one row per route and tier: the token sums,
`call_count` (the calls it replaced) and `is_daily_total`, dated at the start of the day, without a
run or latency (migration 0058). Request counts on the usage screens add `call_count` instead of
counting rows, so they stay exact; latency percentiles ignore the totals. Totals are never folded
again. A chat reply older than 90 days no longer shows its model and tokens (its run link is gone),
as the retention table allows.

**Alternatives.** A separate daily-totals table (every usage query would read two tables); deleting
old records outright (loses the long-term totals the table promises).

**Revisit** if the usage screen ever needs per-call detail older than 90 days.

## ADR-170: Finished runs keep metadata only after 30 days; audit logs after a year (task 9.8, B3, part 2)

**Context.** Architecture 03 section 5 keeps step payloads and tool results for 30 days, then
metadata only, and audit logs for a year (ADR-161 "Not yet"). A run's stored state
(`agent_runs.state`) held every message and tool result for ever, and `audit_logs` had no delete
policy, so nothing could remove a row.

**Decision.** The daily clean-up clears `messages` and `pending` in the state of a finished run
(completed, failed or cancelled) last changed 30 days ago, and keeps the rest (profile, revisions,
counters, data class), which run lists, run detail and a parent's reading of a sub-run use. A run
is spared while its workflow record is not finished, because a dead-letter item (kept 90 days) can
reopen it from its checkpoint (ADR-160); a sub-run is spared while its parent is, because a resumed
parent reads its sub-runs' answers. `updated_at` is not touched, so run duration stays right. Audit
logs older than 365 days are deleted owner by owner, through a new delete policy (migration 0059)
that allows only the owner's own rows older than 365 days: the table stays append-only for a year
in the database, not only in code, and no row can ever be updated.

**Alternatives.** Moving payloads to a separate table removed whole (a migration and a second read
for every resume); a privileged role for audit deletion (another credential to keep).

**Revisit** if research or shopping run states (their working sets) grow large enough to need the
same treatment.

## ADR-171: A tainted run opens only page addresses the owner wrote (task 9.8, security 4 rule 2)

**Context.** Architecture 06 section 4 rule 2 limits page fetches in a tainted run to addresses
that came verbatim from the owner or the search provider; model-built or changed addresses are
blocked. `browser.open_page` only asked for approval in a tainted run (tainted egress), so a run
misled by a page could still propose an allowed-host address carrying private data in its query,
and an owner approving quickly would send it (left open in ADR-162).

**Decision.** A tool names the input field that holds the address it opens (`ownerUrlField`;
`browser.open_page` uses `url`). A run's state records `ownerUrls`: the http(s) addresses in the
owner's own chat messages when the run starts (at most 20, the newest kept), never from Sage's
replies, the chat summary Sage wrote, the model or anything the run read. A sub-run starts with its
parent's, not with addresses in the model-written task. In a tainted run the executor refuses
(`url_not_from_owner`) any address that is not, after URL parsing, exactly one of them, before
approval is asked or anything is fetched, and the model is told to ask the owner for the address.
An allowed address still needs approval as before. Checkpoints written before this hold no
addresses, so a resumed tainted run opens no page. No agent tool returns search-provider results
yet (research and shopping fetch search results in their own pipelines), so only owner addresses
are recorded; a future search tool adds its result addresses the same way.

**Alternatives.** Approval alone (relies on the owner spotting a changed query); allowing links
from opened pages (they come from untrusted content); matching by host only (a query can carry data).

**Revisit** when an agent search tool exists, or if owners need to follow links from pages in a
tainted run (an approval that shows the link's source page).

## ADR-172: Project decisions in the model's context (task 9.9b, AGT-2)

**Context.** AGT-2 builds the context from profile, preferences, project, decisions, summary,
memories and permitted tools. The final report found decisions missing: replies and background runs
saw only open project names. Conversations are not tied to a project yet (task 9.9e), so there is no
single current project to take decisions from.

**Decision.** Replies and chat handoff runs get the owner's 10 newest decisions across projects that
are not archived (by decided day, then creation), each decision and reason cut to 300 characters in
SQL, as a `<decisions>` block beside the profile in the system prompt: owner-written facts, tags
neutralized, never instructions. The bound keeps the block near 1,500 tokens in the worst case.
Decisions are written only by the owner through the project screen, so they do not taint a run.

**Alternatives.** All decisions (unbounded); a model call to pick relevant ones (cost on every
reply); decisions retrieved by similarity like memories (needs embeddings for decisions).

**Revisit** when a conversation has a project (9.9e): then take that project's decisions first.

## ADR-173: Pinned chats and Export as Markdown (task 9.9e)

**Context.** Design 04 sections 4 and 5 list Pin and Export as Markdown in the chat menus, and design
03 shows up to 5 pinned items in the sidebar. The chat list pages by a cursor over `updated_at`.

**Decision.** `conversations.pinned_at` (migration 0060) marks a pinned chat. At most 5 chats are
pinned; the sixth pin is refused with 409 `pin_limit`, counted under a per-owner advisory lock so two
pins at once cannot pass the limit. An archived chat cannot be pinned (409 `archived`), and archiving
unpins. The first page of Active chats without a search carries the pinned chats in `pinned` (oldest
pin first) and every page leaves them out, so the cursor stays on `updated_at`; a search or the
Archived view lists every match with `isPinned` set. The conversation header's actions moved into
one "Chat actions" menu (Rename, Pin or Unpin, Export as Markdown, Archive or Restore, Delete).
Export builds the file in the browser from the loaded chat (title, turns under "You" and "Sage",
cited sources), with a file name of letters, digits and dashes. The total bundle budget rises from
422 to 424 KB for the menu, the Pinned group and the export (423.1 KB measured; a lazily loaded
export added 0.4 KB of chunk overhead, so it is bundled).

**Alternatives.** Pinned first in one ordered list (the cursor would need the pin state); a server
export endpoint (the page already holds every message); no pin limit (the sidebar shows 5).

**Revisit** when the sidebar's pinned section (9.9c) takes pinned projects too: the limit of 5 is
then shared.

## ADR-174: Owner decisions on page size, calendar approvals and passkeys (CR-3)

**Context.** Three Blockers waited for the owner: the 170 KB first-load target per app route (the
framework and app shell alone are about 186 KB), whether guest-free calendar events may skip
approval (ADR-123), and passkeys (ACC-1, optional in the security document).

**Decision (owner, 2026-12-26).** The per-route first-load target is 210 KB, with Zod kept in the
browser; the check's per-route ceiling stays a ratchet below it (208 KB) and is never raised. The
target in architecture 05 and PRD 04 now reads 210 KB. Calendar changes always ask (ADR-123 closed).
Passkeys move to release 2: task 9.9a is done by decision and the final report lists ACC-1 passkeys
as deferred. The total client JavaScript budget rises from 424 to 426 KB for the chat's Move to
project dialog (ADR-175), loaded on first use so no route's first load grows.

**Why.** These are product trade-offs the owner makes; the build follows them.

## ADR-175: A chat belongs to at most one project (task 9.9e)

**Context.** Design 04 sections 4 and 5 show a project chip on chat rows and in the conversation
header, and Move to project in the menus.

**Decision.** `conversations.project_id` (migration 0061) points at one of the owner's projects
through a composite foreign key on project and owner, set to null when the project is deleted.
`PATCH /conversations/{id}` takes `projectId` (a UUID, or null to take the chat out); a project the
owner does not have answers 400 `invalid_input`. Lists and the detail carry `project` (id and name),
the names read in one query per list. The header shows the chip as a link to the project and the
Chat actions menu has Move to project: a dialog with a project select (open projects, plus the
chat's own project even when archived, and "No project"), loaded on first use. List rows show the
project's name.

**Alternatives.** A many-to-many link (the design shows one chip); moving from the composer's
project combobox only (the combobox, 9.9d, is not built yet).

**Revisit** when the combobox (9.9d) lands: the composer's project chip uses it, and project
decisions in the reply context (ADR-172) can take the chat's project first. The composer chip
landed with ADR-178; the reply context still uses all open projects.

## ADR-176: The chat list row menu shares the header's actions (task 9.9e)

**Context.** Design 04 section 4 gives each chat row a menu: Rename, Pin, Move to project, Archive
and Delete. Design 02 and 05 say row actions show on hover or focus on desktop and are always
reachable from a "More" button on touch. On desktop the open chat sits beside the list, so a change
made from its row must also reach its header.

**Decision.** One hook, `useChatActions`, saves rename, pin, move, archive and delete for both the
header and the row menu, with the same danger toasts on failure. The row's More button is always
present for keyboard and screen readers, faded out with a mouse until the row is hovered or holds
focus, and always shown on touch. Rename from a row opens a small dialog (the header keeps inline
editing); Move to project reuses the header's dialog, and both load on first use. Delete asks first.
A saved row change to the open chat is handed to the open conversation, which applies it as the
header would; deleting the open chat goes back to the list. Export as Markdown stays in the header
only, as the design lists it there.

**Alternatives.** Remounting the open conversation after a row change (would cut a streaming
reply); inline rename inside the row (the row is a link, and an input inside it is unclear on
touch).

## ADR-177: Empty-chat suggestions come from a small endpoint and send on click (task 9.9e)

**Context.** Design 04 section 5 shows four suggestion chips in an empty chat, drawn from the
owner's projects and tasks. The chat route cannot load the task and project screens' code (the
client bundle has under 1 KB left), and a long overdue backlog must not hide an urgent task.

**Decision.** `GET /api/v1/conversations/starters` returns four `{ label, prompt }` pairs: up to
two open tasks due today or earlier (highest priority first, then the longest overdue), up to two
of the most recently updated projects that are not archived, then fixed prompts ("Plan my day",
"What's due this week?", "Start a project", "Draft a message") to make four. Titles are put on one
line, cut to 60 characters and quoted in a fixed sentence. The browser fetches the list once the
empty chat shows; until it arrives, or if it fails, only "Research…" shows. Picking a chip sends
its prompt as the owner's message, so it is visible in the stream and goes through the same
checks as typed text; the chips are disabled while the chat is archived or waiting for quota.

**Alternatives.** Filling the composer instead of sending (one more step, and the composer would
need outside state); rendering the suggestions on the server with the conversation (the chat view
loads on the client); building suggestions from memories (not named by the design).

## ADR-178: Combobox, popover and the composer's project chip (tasks 9.9d and 9.9e)

**Context.** Design 02 asks for a searchable select with a create entry ("Create project 'X'")
and a popover (level 2, 8 px offset); design 04 section 5 puts a combobox chip for the chat's
project in the composer. ADR-175 left the composer chip for when the combobox existed.

**Decision.** `Combobox` follows the ARIA 1.2 editable combobox with list autocomplete: focus
stays in the field, the active entry is named by `aria-activedescendant`, typing filters by label
(case and spaces ignored), Enter picks, Escape closes the list and then clears the text. The create
entry appears last when the trimmed text matches no label exactly. Inside a popover the list sits
in the flow and stays open, so Escape there clears the text and then closes the popover. `Popover`
is a non-modal panel named by its title; Escape or a pick returns focus to the trigger, a press
outside closes it without moving focus. The composer chip shows the chat's project (or "No
project") and opens above the composer; picking moves the chat through the same action as the
header's Move to project, and creating makes a project with defaults (medium priority, no dates),
then moves the chat into it. The picker loads on first use, so no route's first load grows. The
total client JavaScript budget rises from 426 to 432 KB for the lazily loaded picker and the
gallery section (431.4 KB measured); the per-route ceiling is unchanged.

**Alternatives.** A native `<select>` in the composer (no search and no create entry); a modal
dialog like Move to project (heavier for a one-tap choice next to the field).

## ADR-179: Tooltips sit fixed beside their trigger; the collapsed rail uses them (task 9.9d)

**Context.** Design 02 gives tooltips `text-xs` on an inverted surface after 400 ms, never with
actions; design 03 shows the collapsed 56 px sidebar rail with tooltips. The rail scrolls, so a
tooltip placed inside it would be clipped, and the rail used the browser's `title` instead.

**Decision.** `Tooltip` shows 400 ms after the pointer rests on its trigger and at once on keyboard
focus (`:focus-visible`), and hides on leaving, blur, a press, Escape or any scroll. It is placed
with fixed coordinates beside the trigger so no scrolling container clips it. When its text repeats
the trigger's accessible name (rail labels) it is hidden from assistive technology; otherwise the
trigger points at it with `aria-describedby`. The collapsed rail's links and New chat use it in
place of `title`. The total client JavaScript budget rises from 432 to 433 KB for it (432.0 KB
measured).

**Alternatives.** The `title` attribute (no delay control, not shown on keyboard focus, not styled);
a portal (more code for the same result as fixed placement).

## ADR-180: One shared table; it scrolls inside its frame and never widens its parent (task 9.9d)

**Context.** Design 02 section 4 specifies tables (muted `text-xs` 500 header, sticky header,
40 px rows, right-aligned tabular numbers, sort arrows, stable column widths while loading), and
design 06 rule 5 lets only tables, code blocks and tab bars scroll sideways, inside themselves,
with a fade at the edge. Four screens (automations, shopping comparison, two monitoring chart
tables) each built their own table with different padding and no edge fade.

**Decision.** `Table` in `src/components/ui/table.tsx` frames a table in a labelled, focusable
region (so a keyboard can scroll it) that scrolls sideways. The edge fade is CSS only
(`scroll-fade`: covers that scroll with the content over shadows fixed to the edges), so tables
stay usable in server components. The frame uses inline-size containment: a wide table never
pushes its card or grid cell wider than the screen, it scrolls instead (the monitoring cards on a
phone grew to 445 px without it). The header row is sticky only when the table is given a height
limit (`maxHeightClass`); in page flow the frame does not scroll vertically, so stickiness would do
nothing. `SortableHeader` sets `aria-sort` on the header and sorts through a button (none, then
ascending, then descending, then ascending); `LoadingRows` fills the real header with skeleton
cells so widths hold. The four existing tables use it. The total client JavaScript budget rises
from 433 to 435 KB (434.5 KB measured): the module is copied into three client route chunks
(automations, shopping, the test-only gallery); the heaviest route is unchanged at 207.2 KB.

**Alternatives.** A client component that measures overflow, shows fade overlays and makes the
region focusable only when it overflows (one less tab stop, but script on every table and the
server-rendered monitoring tables become client code); leaving each screen its own table.

## ADR-181: The sidebar's Pinned and Recent chats load on demand from the chat list (task 9.9c)

**Context.** Design 03 section 2 puts up to 5 pinned items and the last 8 conversations, with a
"View all" link, in the sidebar. The heaviest route is 207.4 of the 208 KB first-load ceiling,
so the shell cannot grow its first load, and the sidebar is hidden on phones and in the rail.

**Decision.** `SidebarChats` (`src/features/shell/sidebar-chats.tsx`) is loaded with
`next/dynamic` only while the expanded sidebar shows (40rem and wider, not collapsed), so phones
neither download it nor ask for the data. It reads the existing first page of the chat list
(`GET /api/v1/conversations?limit=8&archived=false&search=`), which already gives the pinned
chats apart from the 8 newest others (ADR-173); no new endpoint. It validates only the id and
title. It loads again on every navigation and on a `sage:chats-changed` browser event, sent after
any chat action (rename, pin, move, archive, delete) and when a message is saved (the first one
names the chat and every one moves it to the top). A failed load shows nothing: the lists are
shortcuts and the chat screen shows the error. The lists are named "Pinned chats" and "Recent
chats" so they are told apart from the chat screen's own Pinned and Recent lists. Pinned holds
conversations only: projects have no pin yet, and drag to reorder needs a stored order; both are
left for release 2. The total client JavaScript budget rises from 435 to 437 KB (435.7 KB
measured) for the new lazy chunk; first load is unchanged in kind (207.4 KB heaviest).

**Alternatives.** A shell summary endpoint with lists and badge counts together (one request, but
the counts come from five modules and are a separate step); server-rendering the lists in the
layout (no request, but every navigation would have to refresh the layout and phones would pay
for it).

## ADR-182: Shell count badges come from one attention endpoint (task 9.9c)

**Context.** Design 03 shows counts as badges on Tasks (due today), Memory (items to review) and
Activity (failures), a count on the top bar's Approvals button that pulses once when a new one
arrives, and the bell's unread dot. Each count belongs to a different module, and the heaviest
route was 207.4 of the 208 KB first-load ceiling.

**Decision.** `GET /api/v1/attention` returns all five counts from one owner transaction
(`src/server/modules/notifications/attention.ts`), each counted by the module that owns the
records through its service, and matching the screen the badge leads to: Tasks counts what the
Today view lists (open top-level tasks due or scheduled today or earlier, in the owner's time
zone); Memory counts candidates waiting for review; Activity counts runs that failed in the last
24 hours (older failures stay on the Errors tab, so the badge stays news); Approvals counts the
open requests the sheet lists; unread counts in-app notifications. The shell reads it on mount,
on every navigation and when an overlay closes, replacing the separate unread check, so there is
still one request. A failed read keeps the last counts. Badges show nothing for zero, cap the
shown number at 99+ while screen readers hear the real count after the name ("Tasks, 3 due
today"), use the danger tone for failures, and show only a dot in the 56 px rail. The badge
code loads after the page (`next/dynamic`), since the counts arrive after it anyway; first load
grows 0.4 KB (207.8 KB heaviest), total client JavaScript 436.8 of 437 KB.

**Alternatives.** Each screen's own list endpoint (five requests per navigation, and full lists
to count); a server-rendered layout count (every navigation would refresh the layout); polling
(not needed: counts follow navigation and overlays, like the unread dot did).

## ADR-183: Top bar quota ring shows what is left for chat replies (task 9.9c)

**Context.** Design 03 puts a quota indicator in the top bar: a ring in warning and danger
colours by threshold, with details in a popover. Sage has several model routes, each with daily
request and token limits, and the router moves a reply to another route that still has room, so
one route running out does not stop replies. The heaviest route was 207.8 of the 208 KB
first-load ceiling.

**Decision.** `GET /api/v1/quota` (`src/server/modules/monitoring/quota-today.ts`) returns each
route's use of today's limits (the numbers the Monitoring screen shows), the reset time, the
owner's time zone, and `replyShareUsed`: one less the most headroom left on any route that serves
the standard tier, the tier chat replies use. The ring fills with that share and turns amber at
70% and red at 90% (the quota meter's thresholds); its name says the percentage ("Model quota,
42% used today"). Pressing it opens a popover with each route's share (the scarcer of requests
and tokens), its requests and tokens, the reset time in the owner's zone and a link to
Monitoring. It reads on mount, on each navigation and when an overlay closes, like the badges; a
failed read keeps the last value, and nothing shows before the first one. Phones show no quota
in the top bar (design 03 section 4), so they never load the code or make the request. The ring
loads after the page (`next/dynamic`): first load grows 0.2 KB (208.0 KB heaviest, at the
ceiling); total client JavaScript 439.5 KB, the budget raised from 437 to 440 KB for the ring's
chunk (2.6 KB with its popover and contract).

**Alternatives.** The most-used route's share (alarms when one route is busy although replies
still have room); adding quota to the attention response (system data in an owner count read,
and phones would fetch it too); the full monitoring summary (owner statistics and evaluation
reads for one ring).

## ADR-184: Activity line counts working runs in the attention read (task 9.9c)

**Context.** Design 03 runs a 2 px activity line under the top bar whenever any run is active, and
pressing near it shows a popover of running work; design 01 makes it a 1.2 s accent sweep that
holds still with reduced motion. The shell already reads one attention response for its badges
(ADR-182). The heaviest route was 208.0 KB, 44 bytes under the 208 KB ceiling.

**Decision.** The attention response gains `workingRuns`: the owner's runs queued or running.
Runs waiting for an approval or for quota are not working, so they light no line (the Approvals
badge and Activity show them). The shell reads the counts again when a chat message is saved
(a reply run starts, the existing chats-changed event) and, while `workingRuns` is above zero,
every 4 seconds when the page is visible, so the line leaves when the work ends without a
navigation. While runs work, the top bar shows the line along its lower edge and a small
activity button named "Running work, N working". On wide screens it opens a popover that reads
Home's Running work list on opening (up to 5 unfinished runs, each named as Activity names it,
with its status pill and time running, linking to its detail) and links to Activity; phones
have no room for a 288 px popover beside the right-hand icons, so there the button is a link to
Activity. Its code loads only while runs work (`next/dynamic`, 3.3 KB). To make room in first
load, the research start dialog, which mounts only when opened, now loads on demand like the
shopping and engineering dialogs: the heaviest route falls to 206.3 KB and the ceiling ratchets
down to 207 KB. Splitting it copies shared modules into its lazy chunk, so total client
JavaScript is 448.8 KB and its budget rises from 440 to 449 KB.

**Alternatives.** A separate `/runs/working` read (a second poll beside the badge read); server
push (no live channel exists in release 1, ADR-049); counting runs that wait for an approval
(the line would claim work while nothing moves); a popover on phones (no room; sheets replace
popovers there, and Activity already lists running work).

## ADR-185: Account menu from an initials avatar (task 9.9c)

**Context.** Design 03 puts an avatar menu (theme, keyboard shortcuts, sign out) in the sidebar
footer and an avatar at the right of the phone top bar. The footer had a separate theme button
and sign-out button. No picture of the owner is stored (the GitHub profile picture would be an
outside request on every page), and the heaviest route was 206.3 KB of the 207 KB ceiling.

**Decision.** The signed-in layout reads the owner's name (profile display name, else the
sign-in login) inside the owner's transaction and passes it to the shell. The avatar is a 24 px
accent-soft circle with up to two initials (first and last words, whole graphemes), drawn by CSS
from a data attribute so the trigger's visible text is the name alone and its accessible name
"Account: <name>" contains it (WCAG 2.5.3). The shared dropdown menu gains a custom trigger and an
"above-start" placement in fixed position, measured on opening and closed on scroll or resize,
so the scrolling sidebar does not clip it; the collapsed rail shows only the avatar. The menu
holds the theme control (named with the current choice), Keyboard shortcuts (wide screens) and
Sign out. Phones show the avatar in the top bar with theme and sign out; the More sheet keeps its
rows. The menu's code loads after the page behind a same-height placeholder: the heaviest route
is 206.4 KB. The rail's New chat button now uses the icon size, which fixes its plus icon being
squeezed to a dot by the text button's padding.

**Alternatives.** The GitHub picture (an outside image request and a stored URL); a popover
instead of a menu (the items are actions, so menu semantics fit); keeping the separate footer
buttons (design 03 groups them in one menu).

## ADR-186: Breadcrumb from the path, with kind names for records (task 9.9c)

**Context.** Design 03 puts a breadcrumb of the current location at the left of the wide top bar,
truncating from the middle; phones show the page title alone. The top bar showed the section's
title only. Record names (a project's or a task's) are known only to the screen that loads the
record, and the heaviest route is within 1 KB of its ceiling.

**Decision.** The breadcrumb is derived from the path with no request: the section (linking to
it), then, below a section, the page: a subpage by its name (New, Review, Rules) or a record by
its kind (Conversation, Task, Project, Document, Automation; Research report, Shopping comparison
and Run for records kept in folders that have no page of their own, so no crumb links to a
missing page). The record's own name is the page heading right under the bar. It is a labelled
`nav` with an ordered list; the last crumb is the current page (`aria-current="page"`), the
section keeps its width and the last crumb truncates, so the bar never widens (with at most two
crumbs, the middle is the end of the trail). Phones keep the section title.

**Alternatives.** Record names published by each screen through a shell context (ten screens
changed, a second render of the bar, names that differ from the heading while they load); a
breadcrumb read from the server (a request per navigation for words already on the page).

**Revisit.** When a screen gains deeper levels (a project's tab as its own page), add the level.

## ADR-187: The right panel is deferred to release 2 (task 9.9c)

**Context.** Design 03 and 04 show a 360 px right panel (docked at `xl`, an overlay at `lg`) for a
conversation's sources and run details. ADR-020 opened citations on the document page until the
panel exists. Today every source chip opens its document at the passage, tool blocks and plan
cards show their details in the stream, background work links to its run detail page, and phones
use sheets (design 06). The heaviest route is 206.4 KB of the 207 KB ceiling (CR-3).

**Decision.** Release 1 ships without the right panel. Sources and run details keep opening in
place (expanded tool blocks) or on their own pages (document passage, run detail), which work at
every width and need no extra code in first load. The `complementary` landmark is added with the
panel. Task 9.9c is settled by this decision; the final report lists the right panel as deferred.

**Alternatives.** Build the panel now (a third layout state for the conversation screen, a
selected-message model, and code that must load lazily to stay under the ceiling) late in the
release, after the screens it would show were verified on their own pages.

**Revisit.** Release 2, with the selected-message state for chat.

## ADR-188: A chat starter never grants an act or an address (task 9.9f review)

**Context.** The empty-chat starters (ADR-177) quote task and project titles, and a picked starter
is sent as the owner's message. Owner messages are the trusted source for the acting tools a run may
propose (ADR-089) and for the addresses a tainted run may open (ADR-171). A title is not always the
owner's own words: the chat task tool writes the model's title, also in a reply that read documents,
and an accepted suggestion keeps text drawn from outside content. A hostile page could plant a task
"Submit form at https://…" that a tap would turn into an owner request.

**Decision.** A starter is offered only when its whole prompt gives no requested act
(`requestedActs`) and no address (`ownerUrlsOf`), checked with the same parsers that grant them, so
the two can never drift apart. Up to six due tasks are read so a refused title leaves room for the
next; labels are distinct (two due tasks may share a title). Found in the independent review before
the final report; the same review also led to decisions and reasons collapsed to one line in the
model context, an explicit owner filter on the login read, and a partial index for the activity
line's working-run count.

**Alternatives.** Mark starter messages so they feed neither `requestedActs` nor `ownerUrls` (a new
client-to-server flag on every send, and the owner could not ask through a starter at all); keep
a taint flag on tasks (a migration and every writer to change, and accepted suggestions would still
need it).

**Revisit.** When tasks gain their own taint flag, starters can quote tainted titles as data only.
