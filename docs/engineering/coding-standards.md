# Coding standards

Sage is written the way a senior architect would want to maintain it for years: clear boundaries,
explicit contracts, small readable units, tests that prove behaviour, and no cleverness that the
next reader has to decode. These rules are binding. Breaking one needs a written reason in the
commit or pull request.

## 1. Sources of truth

| Area                     | Standard                                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Frontend                 | [frontend-axiom](https://github.com/zrajesh/frontend-axiom): principles, house decisions, lint rule, audit |
| Backend                  | [backend-axiom](https://github.com/zrajesh/backend-axiom): principles, security and data rules, audit      |
| Product and architecture | `docs/prd`, `docs/architecture`, `docs/decisions`                                                          |
| UI                       | `docs/design`                                                                                              |
| This file                | Project-specific rules on top of the above                                                                 |

Where they conflict, security wins, then the axiom rules, then this file, then personal taste.

**How the axiom "never guess, ask" rule applies to an unattended build:** first look in the
documents and the code. If the answer is there, follow it. If it is genuinely undecided and the
choice is reversible, take the option the architecture documents point to, record it as a decision
record, and continue. If it is irreversible, costs money, or weakens security or privacy, record it
as a blocker in `PROGRESS.md` and work on something else.

## 2. Architecture discipline

- Layers depend inward: route handler → service → repository → database. Handlers hold no
  business logic; repositories know nothing about HTTP.
- Modules talk only through exported service functions. No module reads another module's tables.
- Platform concerns (models, storage, email, search) sit behind interfaces in
  `src/server/platform`; business code never imports a vendor SDK directly.
- Contracts (Zod schemas in `src/contracts`) are written before the code that uses them. No field
  name is invented during implementation.
- Feature-first folders; shared code only after the third real use; no barrel files.
- Boundaries are enforced by lint rules, not by convention.

## 3. TypeScript

- `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`.
- No `any`. No `as` casts except at validated boundaries, with a comment. No non-null `!`.
- External data (requests, responses, environment, storage, model output) is parsed with Zod
  before use. Inside the boundary, types are trusted.
- Discriminated unions for states and results; exhaustive `switch` with a `never` check.
- Prefer `type` aliases and plain functions; classes only where state and behaviour truly belong
  together.
- Destructure to leaf values, following the frontend-axiom rule and its two exceptions.
- No enums; use `as const` objects or string literal unions.

## 4. Size and complexity

| Limit                     | Value                                          |
| ------------------------- | ---------------------------------------------- |
| Function length           | 80 lines                                       |
| Cyclomatic complexity     | 15                                             |
| Nesting depth             | 5                                              |
| File length               | 300 lines (split by responsibility above this) |
| Function parameters       | 3, then use an options object                  |
| Duplicated 5-line windows | 15% of a module                                |

Enforced by lint at `error`.

## 5. Naming

| Thing                | Convention                                     | Example                           |
| -------------------- | ---------------------------------------------- | --------------------------------- |
| Files                | kebab-case                                     | `approval-service.ts`             |
| Components           | PascalCase                                     | `ApprovalCard`                    |
| Functions, variables | camelCase, verbs for functions                 | `consumeApproval`, `pendingCount` |
| Booleans             | `is`, `has`, `can`, `should`                   | `isTainted`                       |
| Constants            | SCREAMING_SNAKE only for true module constants | `MAX_TOOL_CALLS`                  |
| Database             | snake_case, plural tables                      | `tool_executions`                 |
| Events               | `noun.verb` past tense                         | `run.completed`                   |

Names describe intent, not type (`pendingApprovals`, not `approvalArray`). No abbreviations except
widely known ones (`id`, `url`, `db`).

## 6. Errors

- Domain errors are typed (`NotFoundError`, `ConflictError`, `ApprovalExpiredError`) with a stable
  `code`. Handlers map them to the shared error format.
- Never swallow an error. Catch only to add context, translate, retry or recover.
- Expected outcomes (not found, quota exhausted) return results; unexpected ones throw.
- Every external call has a timeout and a classified failure (retryable or permanent).
- Messages shown to the owner are safe and helpful; details go to logs with the request ID.

## 7. Data and side effects

- Every multi-step write is one transaction. Outbox rows are written in the same transaction as the
  change that causes them.
- Every retryable mutation is idempotent or carries an idempotency key.
- Queries use the query builder with parameters. No string-built SQL, shell commands or URLs from
  input.
- Migrations are additive and reversible; never edited after merge.
- No hidden global state. Configuration comes from a validated config module read once.

## 8. Frontend specifics

- Components render; hooks own logic; API modules own fetching. No `fetch` in components.
- Five data states on every data surface.
- Server components by default; `"use client"` only where interaction needs it, as low in the tree
  as possible.
- Stable references for anything reaching dependency arrays, memoized children or context.
- Design tokens only; follow `docs/design`.
- Accessibility is part of correctness, not polish.

## 9. Comments and documentation

- Code explains _what_; comments explain _why_: constraints, trade-offs, links to decisions.
  No comments that restate the code; no commented-out code.
- Every module has a short header comment stating its responsibility and its public functions.
- Public functions document non-obvious behaviour, errors thrown and side effects.
- Decisions with long-term consequences get a decision record in `docs/decisions`.
- `TODO` only with a tracked item in `PROGRESS.md`.

## 10. Testing

Risk-weighted, as in both axiom standards:

| Code                                                                      | Requirement                                                             |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Authentication, authorization, approvals, money and date math, migrations | Every branch and error path                                             |
| Business logic, agent loop, routing, state machines                       | Thorough, with failure injection                                        |
| Endpoints                                                                 | Success and validation-failure paths, plus a second-user isolation test |
| Feature components                                                        | All five data states and main interactions                              |
| Layout-only components                                                    | Light                                                                   |

- Tests run against a real Postgres; external services are faked at the network boundary.
- Tests are deterministic: fixed clocks, seeded randomness, no real network.
- Test names state behaviour: `rejects an approval whose input changed`.
- Tests ship in the same commit as the code.

## 11. Logging and observability

Structured JSON logs with request and run IDs; no personal content or secrets; one log line per
meaningful event, not per function.

## 12. Dependencies

Added only with a stated reason, preferring well-maintained, small, typed libraries. Exact versions
in the lockfile. No dependency for something a few lines of clear code can do.

## 13. Commits and pull requests

- Small, focused commits; each one builds and passes tests.
- Message: imperative summary under 72 characters, blank line, why and what changed.
- One feature per pull request or direct push; pushed as soon as it is verified.
- Before every push: lint, types, tests, secret scan, and the repository rules in
  `CONTRIBUTING.md` (including the authorship rule).

## 14. Review gates

Every feature passes, in order:

1. Automated checks: format, lint (including the vendored frontend-axiom rule), types, tests,
   bundle budgets, accessibility scan, secret scan.
2. Self-review against this file and the relevant axiom principles.
3. At the end of every phase: an independent fresh-eyes audit using the frontend-axiom and
   backend-axiom audit checklists. Findings marked critical or important are fixed before the next
   phase starts.
4. Before release: a full security review and both audits over the whole code base.
