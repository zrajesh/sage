# Architecture 04: Agent and models

Provider facts were checked on 2026-11-29. Free limits change; they are configuration, not code.

## 1. Data classes

Every model request is labelled with the most sensitive data it contains.

| Class       | Examples                                           |
| ----------- | -------------------------------------------------- |
| `public`    | Web pages, public repositories, published articles |
| `personal`  | Messages, memories, tasks, projects, calendar      |
| `sensitive` | Email bodies, private documents, private code      |
| `secret`    | Credentials, keys. **Never sent to any model**     |

## 2. Providers

| Provider                          | Cost                   | Data use found                                                                                                                                                            | Allowed classes                                      |
| --------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Groq                              | Free plan              | Agreement forbids training on inputs or outputs without permission; no retention by default, troubleshooting logs up to 30 days; zero-retention setting                   | public, personal, sensitive (with zero retention on) |
| Cloudflare Workers AI             | 10,000 neurons per day | States it does not train on customer content                                                                                                                              | public, personal, sensitive                          |
| Gemini free tier                  | Free                   | Content used to improve products; human reviewers may read it; terms say not to submit personal information, and describe the service as for professional or business use | `public` only, off by default                        |
| Paid frontier provider (optional) | Paid                   | Commercial terms with no training on inputs                                                                                                                               | All except secret; off by default                    |

Not used: Cerebras (time-limited trial), Mistral (API requires billing), OpenRouter free models (50
requests a day and per-provider data terms), Vercel AI Gateway free credit (limited model set, no
zero-retention on free credit).

The router **never** falls back to a provider that is not allowed for the request's class. This is
enforced in code and covered by tests.

## 3. Task tiers and routing

| Tier        | Work                                                             | First choice                                      | Fallback                                                  |
| ----------- | ---------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------- |
| T0 guard    | Input screening, classification of untrusted text                | Groq prompt-guard model                           | Cloudflare small model                                    |
| T1 light    | Intent, quick capture, titles, extraction, short summaries       | Groq `openai/gpt-oss-20b`                         | Cloudflare `glm-4.7-flash`                                |
| T2 standard | Chat, tool use, briefings                                        | Groq `openai/gpt-oss-120b`                        | Groq `qwen/qwen3.8-27b` (preview), Cloudflare large model |
| T3 deep     | Planning, research synthesis, architecture review, weekly review | Groq `openai/gpt-oss-120b`, high reasoning effort | Cloudflare large tool-capable model                       |
| Embedding   | Memory and documents                                             | Cloudflare `bge-m3`                               | None; queue                                               |
| Rerank      | Only if evaluation shows a gain                                  | Cloudflare `bge-reranker-base`                    | Skip                                                      |

The lowest tier that passes its evaluation is used. Model IDs, availability on the free plan, tool
support and embedding dimensions are confirmed with live calls in phase 0 before the schema is fixed.

**Why embeddings are not from Voyage:** it offers a large free allowance, but opting out of training
requires a payment method on file.

### Optional paid profile

Setting a paid provider key and a monthly cap moves T1, T2 and T3 to that provider's small,
standard and large models. No code changes. The provider must offer commercial terms without
training on inputs. Prices are recorded in configuration when it is enabled.

## 4. Quota-aware routing

Groq's published limits for the main models were 30 requests per minute, 1,000 per day, **8,000
tokens per minute** and 200,000 per day. Its pages disagree about which plan this table describes, so
the real numbers are read from the account in phase 0.

These limits shape the design:

- A single request must fit the per-minute token limit, so the context budget comes from provider
  configuration (about 6,000 input and 1,500 output tokens at 8,000 per minute).
- At most 8 tool definitions are offered per step, chosen by intent.
- Large work is split into small map and combine steps.

**Algorithm**

1. Filter routes by data class, then capability (tools, structured output, context size).
2. Reserve estimated tokens in `quota_ledger` in a transaction.
3. Call with timeout. On success, record actual use from the response and rate-limit headers.
4. On 429 or failure, release, open a circuit for that route, try the next allowed one.
5. If none has quota: interactive work reports the reset time; background work sleeps until then.

**Daily reserve:** a share of each daily quota (default 30%) is kept for interactive chat so
background work cannot consume it.

**Hard cost stop:** a paid route needs an explicit enable flag and a monthly cap; calls stop at the
cap.

**Estimate, to be measured:** a briefing uses about 15,000 tokens and a research report 100,000 to
150,000. On one 200,000-token daily limit that is one or two large reports a day.

Provider quirk to handle: Groq did not support strict structured output together with streaming or
tool use. Structured results use a separate call.

## 5. Agent loop

```text
load run state
while not finished:
    check cancel, time, iteration, tool-call and token limits
    context = build(run, budget)
    output  = router.generate(tier, dataClass, context, tools)
    persist step
    if output has tool calls:
        for each call:
            validate input → check permission → apply taint rules → need approval?
            if approval needed: save, pause, return
            execute once (idempotency key = run, step, call index)
            persist result with trust label
    else:
        validate answer → finish
```

| Limit (default)                             | Chat                 | Background          |
| ------------------------------------------- | -------------------- | ------------------- |
| Model iterations                            | 8                    | 40                  |
| Tool calls                                  | 12                   | 80                  |
| Wall time                                   | 120 s, then hand off | 6 h including waits |
| Identical tool call repeats                 | 2                    | 2                   |
| Plan revisions after failed steps (ADR-090) | 2                    | 4                   |
| Delegation depth                            | 0                    | 1                   |

**Components** are separate modules: intent (a T1 call), context builder, planner (structured plan
with steps, dependencies and completion criteria), tool selection, execution controller, response
synthesizer. Completion criteria are checked against tool results, not the model's claim.

**Model output is untrusted:** tool arguments are schema-validated; one repair attempt, then a
structured error.

**Prompts** live in `src/server/agent/prompts`, versioned, and each step records the version.

## 6. Context budget

| Part                                  | Share of input |
| ------------------------------------- | -------------- |
| Instructions and policies             | 15%            |
| Tool definitions                      | 20%            |
| Profile and preferences               | 5%             |
| Retrieved memory and knowledge        | 30%            |
| Conversation summary and recent turns | 25%            |
| Reserve                               | 5%             |

Unused shares move to retrieval. Content is cut at item boundaries, never silently mid-record, and
the step records what was left out.

## 7. Memory pipeline

```text
event → extract candidates (T1, no tools) → schema check → relevance → sensitivity
      → duplicate and conflict check → trust tier → auto-save or review inbox → embed
```

- Auto-save only owner statements that conflict with nothing and are not sensitive.
- Inferred candidates go to review. Untrusted sources can never auto-save.
- Extraction failure leaves the conversation intact and retries later.

**Retrieval:** SQL filter (owner, status, validity, project) → keyword and vector search in parallel
→ reciprocal rank fusion → weight by trust and recency → remove duplicates and superseded → fit
budget.

## 8. Knowledge retrieval

Ingestion: validate type and size → extract text → normalize → split by headings into about 300-token
chunks with overlap → metadata → embed in batches → index. Hash prevents duplicate ingestion.

Query: rewrite if needed → filter collection and owner → hybrid search → fuse → top passages →
answer citing passage IDs → verify each cited ID was supplied → render links.

## 9. Research and engineering agents

Research runs as a workflow: questions → searches → fetch (guarded) → per-source extraction in small
tool-free calls → cross-check → synthesis from extracted facts only → citation check → save.

Engineering reads through the GitHub API, builds a file map, selects files by relevance, reviews in
chunks and cites file and line. Large repositories are sampled and the report says what was skipped.

## 10. Evaluation

| Kind                                                         | Runs                             | Uses quota |
| ------------------------------------------------------------ | -------------------------------- | ---------- |
| Deterministic rules (permissions, approvals, routing, state) | Every change                     | No         |
| Recorded model responses                                     | Every change                     | No         |
| Live smoke set, about 20 cases                               | Daily at most, and per phase     | Yes        |
| Full live set                                                | Before release, spread over days | Yes        |

Cases cover the specification's list plus injection attempts. Metrics: completion, tool selection,
argument validity, memory retrieval, groundedness, approval compliance, recovery, tokens per task.
Deterministic scoring is preferred; model grading only for meaning, and never by the model under
test where another is available.
