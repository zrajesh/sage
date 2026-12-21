/**
 * Conversation persistence. Only this file and history-repository.ts (summaries and bounded
 * history reads) query conversations, conversation_messages and conversation_summaries.
 * Every function takes a transaction from withOwner(), so row-level security scopes each query.
 */
import type { Citation, Plan, ToolBlock } from "@/contracts/chat";
import { uuidv7 } from "@/server/platform/db/ids";
import { toJsonValue } from "@/server/platform/db/json";
import type { Tx } from "@/server/platform/db/tx";

export type ConversationRow = {
  id: string;
  title: string;
  archived_at: Date | null;
  pinned_at: Date | null;
  project_id: string | null;
  updated_at: Date;
  preview: string;
};

export type MessageRow = {
  id: string;
  role: string;
  content: string;
  /** Stored jsonb; parsed with the citation contract before use. */
  citations: unknown;
  /** Stored jsonb; parsed with the tool block contract before use. */
  tool_blocks: unknown;
  /** Stored jsonb; parsed with the plan contract before use. */
  plan: unknown;
  /** Tokens per model route of the run that wrote the reply, routes in order of last use. */
  usage: { routeKey: string; tokens: number }[] | null;
  created_at: Date;
};

export type ListQuery = {
  isArchived: boolean;
  /** "only" lists the pinned chats, "exclude" leaves them out (they are shown above), "any" both. */
  pinned: "only" | "exclude" | "any";
  search: string | undefined;
  limit: number;
  before: { updatedAt: string; id: string } | undefined;
};

const PREVIEW = `coalesce((select left(m.content, 140) from conversation_messages m
  where m.conversation_id = c.id order by m.created_at desc, m.id desc limit 1), '')`;

export async function insertConversation(
  tx: Tx,
  input: { userId: string; title: string; documentId: string | null },
) {
  const { userId, title, documentId } = input;
  const id = uuidv7();
  await tx`insert into conversations (id, user_id, title, document_id)
    values (${id}, ${userId}, ${title}, ${documentId})`;
  return id;
}

/** Escapes LIKE wildcards so a search for "100%" matches the text, not everything. */
function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, "\\$&")}%`;
}

export async function listConversations(tx: Tx, query: ListQuery): Promise<ConversationRow[]> {
  const { isArchived, pinned, search, limit, before } = query;
  const pattern = search === undefined ? null : likePattern(search);
  const { updatedAt = null, id: beforeId = null } = before ?? {};
  return await tx<ConversationRow[]>`
    select c.id, c.title, c.archived_at, c.pinned_at, c.project_id, c.updated_at,
      ${tx.unsafe(PREVIEW)} as preview
    from conversations c
    where (c.archived_at is not null) = ${isArchived}
      and (${pinned} = 'any' or (c.pinned_at is not null) = (${pinned} = 'only'))
      and (${pattern}::text is null
        or c.title ilike ${pattern}
        or exists (select 1 from conversation_messages m
          where m.conversation_id = c.id and m.content ilike ${pattern}))
      and (${updatedAt}::timestamptz is null
        or (date_trunc('milliseconds', c.updated_at), c.id) < (${updatedAt}::timestamptz, ${beforeId}::uuid))
    order by date_trunc('milliseconds', c.updated_at) desc, c.id desc
    limit ${limit + 1}`;
}

/** The pinned active chats, in the order they were pinned. */
export async function listPinnedConversations(tx: Tx, limit: number): Promise<ConversationRow[]> {
  return await tx<ConversationRow[]>`
    select c.id, c.title, c.archived_at, c.pinned_at, c.project_id, c.updated_at,
      ${tx.unsafe(PREVIEW)} as preview
    from conversations c
    where c.pinned_at is not null and c.archived_at is null
    order by c.pinned_at, c.id
    limit ${limit}`;
}

export async function findConversation(tx: Tx, id: string) {
  const rows = await tx<(Omit<ConversationRow, "preview"> & { document_id: string | null })[]>`
    select id, title, archived_at, pinned_at, project_id, updated_at, document_id
    from conversations where id = ${id}`;
  return rows[0];
}

export async function listMessages(tx: Tx, conversationId: string): Promise<MessageRow[]> {
  return await tx<MessageRow[]>`
    select m.id, m.role, m.content, m.citations, m.tool_blocks, m.plan, m.created_at, u.usage
    from conversation_messages m
    left join lateral (
      select json_agg(json_build_object('routeKey', r.route_key, 'tokens', r.tokens)
        order by r.last_at, r.route_key) as usage
      from (
        select route_key, sum(input_tokens + output_tokens)::int as tokens, max(created_at) as last_at
        from usage_records where run_id = m.run_id::text group by route_key
      ) r
    ) u on m.run_id is not null
    where m.conversation_id = ${conversationId} and m.role in ('user', 'assistant')
    order by m.created_at, m.id`;
}

export type NewMessage = {
  userId: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  tools?: ToolBlock[];
  plan?: Plan | null;
  /** The run that wrote a reply; its usage records show the model and quota used (CHAT-10). */
  runId?: string;
};

export async function insertMessage(tx: Tx, input: NewMessage): Promise<string> {
  const { userId, conversationId, role, content, citations = [], tools = [], runId } = input;
  const { plan = null } = input;
  const id = uuidv7();
  await tx`
    insert into conversation_messages
      (id, user_id, conversation_id, role, content, citations, tool_blocks, plan, run_id)
    values (${id}, ${userId}, ${conversationId}, ${role}, ${content},
      ${tx.json(toJsonValue(citations))}, ${tx.json(toJsonValue(tools))},
      ${plan === null ? null : tx.json(toJsonValue(plan))}, ${runId ?? null})`;
  await tx`update conversations set updated_at = now() where id = ${conversationId}`;
  return id;
}

/** Deletes an owner message and every message after it. False when it is not an owner message here. */
export async function deleteFromMessage(
  tx: Tx,
  input: { conversationId: string; messageId: string },
): Promise<boolean> {
  const { conversationId, messageId } = input;
  // The cut-off is compared inside the database: a JavaScript Date keeps only milliseconds, so a
  // reply stored in the same millisecond as the edited message would be deleted with it.
  const deleted = await tx<{ id: string }[]>`
    with target as (
      select created_at, id from conversation_messages
      where id = ${messageId} and conversation_id = ${conversationId} and role = 'user'
    )
    delete from conversation_messages
    where conversation_id = ${conversationId}
      and (created_at, id) >= (select created_at, id from target)
    returning id`;
  return deleted.length > 0;
}

export type ConversationChange = {
  id: string;
  title?: string | undefined;
  isArchived?: boolean | undefined;
  isPinned?: boolean | undefined;
  /** Undefined keeps the project; null takes the chat out of it. */
  projectId?: string | null | undefined;
  now: Date;
};

/** Archiving also unpins: an archived chat is out of the way, never pinned (design 03). */
export async function updateConversation(tx: Tx, input: ConversationChange): Promise<boolean> {
  const { id, title, isArchived, isPinned, projectId, now } = input;
  const archive = isArchived ?? null;
  const pin = isPinned ?? null;
  const isMoving = projectId !== undefined;
  const rows = await tx`
    update conversations set
      title = coalesce(${title ?? null}, title),
      project_id = case when ${isMoving} then ${projectId ?? null}::uuid else project_id end,
      archived_at = case when ${archive}::boolean is null then archived_at
        when ${archive}::boolean then coalesce(archived_at, ${now}) else null end,
      pinned_at = case when ${archive}::boolean then null
        when ${pin}::boolean is null then pinned_at
        when ${pin}::boolean then coalesce(pinned_at, ${now}) else null end
    where id = ${id} returning id`;
  return rows.length === 1;
}

/** How many chats the owner has pinned; holds the owner's pin lock so two pins count one at a time. */
export async function countPinnedLocked(tx: Tx, userId: string): Promise<number> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`conversation_pins:${userId}`}, 0))`;
  const [row] = await tx<{ count: number }[]>`
    select count(*)::int as count from conversations where pinned_at is not null`;
  return row?.count ?? 0;
}

export async function deleteConversation(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`delete from conversations where id = ${id} returning id`;
  return rows.length === 1;
}

/** The text of one of the owner's own messages in a conversation, if it still exists. */
export async function findOwnerMessageText(
  tx: Tx,
  ref: { conversationId: string; messageId: string },
): Promise<string | undefined> {
  const { conversationId, messageId } = ref;
  const rows = await tx<{ content: string }[]>`
    select content from conversation_messages
    where id = ${messageId} and conversation_id = ${conversationId} and role = 'user'`;
  return rows[0]?.content;
}

export async function lockConversation(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`select id from conversations where id = ${id} for update`;
  return rows.length === 1;
}

/** The newest owner message or reply of a conversation: what decides whether a turn is open. */
export async function findLastMessage(
  tx: Tx,
  conversationId: string,
): Promise<{ role: string; plan: unknown; created_at: Date } | undefined> {
  const rows = await tx<{ role: string; plan: unknown; created_at: Date }[]>`
    select role, plan, created_at from conversation_messages
    where conversation_id = ${conversationId} and role in ('user', 'assistant')
    order by created_at desc, id desc limit 1`;
  return rows[0];
}

/** The owner's newest message in a conversation, if any. */
export async function findLastOwnerMessage(
  tx: Tx,
  conversationId: string,
): Promise<{ id: string; content: string } | undefined> {
  const rows = await tx<{ id: string; content: string }[]>`
    select id, content from conversation_messages
    where conversation_id = ${conversationId} and role = 'user'
    order by created_at desc, id desc limit 1`;
  return rows[0];
}

/** The id of the owner's newest message in a conversation, if any. */
export async function findLastOwnerMessageId(
  tx: Tx,
  conversationId: string,
): Promise<string | undefined> {
  const rows = await tx<{ id: string }[]>`
    select id from conversation_messages
    where conversation_id = ${conversationId} and role = 'user'
    order by created_at desc, id desc limit 1`;
  return rows[0]?.id;
}

/**
 * The owner message a run's first saved reply answered: the newest owner message before it.
 * Undefined when the run saved no reply here or the message is gone.
 */
export async function findTurnOfRun(
  tx: Tx,
  input: { conversationId: string; runId: string },
): Promise<{ id: string; content: string } | undefined> {
  const { conversationId, runId } = input;
  const [row] = await tx<{ id: string; content: string }[]>`
    with reply as (
      select created_at, id from conversation_messages
      where conversation_id = ${conversationId} and run_id = ${runId} and role = 'assistant'
      order by created_at, id limit 1
    )
    select m.id, m.content from conversation_messages m, reply
    where m.conversation_id = ${conversationId} and m.role = 'user'
      and (m.created_at, m.id) < (reply.created_at, reply.id)
    order by m.created_at desc, m.id desc limit 1`;
  return row;
}
